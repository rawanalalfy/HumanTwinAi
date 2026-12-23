"""Fix my plate and Cook with what I have: both read and answer; nothing is saved (see plate.py)."""

import asyncio
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import DB, Me
from app.common.errors import ApiError, ErrorBody
from app.kg.bridge import get_kg
from app.nutrition.schemas import TotalsOut
from app.recommend import plate
from app.recommend.explain import totals_out
from app.recommend.interfaces import Candidate, CandidateItem, Context
from app.recommend.roles import CataloguePlanner, PreferenceRules, RuleSafetyChecker
from app.recommend.router import CheckOut, Fix, MealType, SuggestedItemOut, check_out
from app.recommend.service import load_context
from app.safety.checks import Check
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin, latest_state

router = APIRouter(prefix="/api/v1/plate", tags=["plate"])
ERRORS: dict[int | str, dict[str, Any]] = {c: {"model": ErrorBody} for c in (401, 404, 409, 422)}


class FixPlateIn(BaseModel):
    catalogue_meal_id: uuid.UUID
    local_time: AwareDatetime = Field(description="The phone's clock with its UTC offset")


class PlateChangeOut(BaseModel):
    name: str
    from_grams: float
    to_grams: float = Field(description="0 means it is left out")


class FixPlateOut(BaseModel):
    status: Literal["fixed", "passes_already", "not_the_plate", "no_fix_found", "check_failed"]
    twin_version: int
    catalogue_meal_id: uuid.UUID
    meal: str
    items: list[SuggestedItemOut]
    problems: list[str] = Field(description="Why the meal does not pass as it is")
    checks: list[CheckOut]
    message: str
    tried: int = Field(description="How many changes were tried, smallest first")
    changes: list[PlateChangeOut]
    changed_items: list[SuggestedItemOut] = Field(description="The whole changed meal; empty when no fix was found")
    changed_totals: TotalsOut | None
    changed_checks: list[CheckOut]
    notes: list[str]


class KitchenFoodOut(BaseModel):
    food_id: uuid.UUID
    name: str
    category: str | None
    meals: int


class KitchenOut(BaseModel):
    foods: list[KitchenFoodOut]


class CookIn(BaseModel):
    have: list[uuid.UUID] = Field(max_length=500, description="Foods in the kitchen, from GET /plate/kitchen")
    meal_type: MealType | None = None
    local_time: AwareDatetime


class CookMealOut(BaseModel):
    catalogue_meal_id: uuid.UUID
    name: str
    name_ar: str | None
    meal_types: list[str]
    items: list[SuggestedItemOut]
    totals: TotalsOut
    missing: str | None = Field(description="The one ingredient that was not ticked")
    checks: list[CheckOut]
    reason: str | None = Field(description="Why this meal is not offered")


class CookOut(BaseModel):
    twin_version: int
    ready: list[CookMealOut]
    almost: list[CookMealOut]
    blocked: list[CookMealOut]
    message: str | None
    fix: Fix | None


def _checks(found: list[Check] | tuple[Check, ...]) -> list[CheckOut]:
    return [check_out(c.as_dict() | {"trace": len(c.trace)}) for c in found]


def _items(items: tuple[CandidateItem, ...]) -> list[SuggestedItemOut]:
    return [
        SuggestedItemOut(food_id=i.food_id, name=i.name, grams=float(i.grams), fdc_id=i.fdc_id, food_name=i.fdc_name)
        for i in items
    ]


def _totals(c: Candidate) -> TotalsOut:
    return TotalsOut.model_validate(totals_out(c))


async def _context(db: AsyncSession, user_id: uuid.UUID, day: date, meal_type: str | None = None) -> Context:
    if await latest_state(db, (await get_twin(db, user_id)).twin_id) is None:
        raise ApiError(
            409, "profile_needed", "Fill in your profile first, so there is something to check meals against."
        )
    return await load_context(db, user_id, {"local_date": day.isoformat(), "meal_type": meal_type})


def _day(local_time: datetime) -> date:
    if abs(local_time - datetime.now(UTC)) > timedelta(days=1):
        raise ApiError(422, "validation_error", "The device clock differs too much from the server.", "local_time")
    return local_time.date()


def _tools() -> tuple[RuleSafetyChecker, PreferenceRules]:
    dri = get_dri()
    return RuleSafetyChecker(KnowledgeEvidence(get_kg()), dri), PreferenceRules(dri)


@router.post("/fix", response_model=FixPlateOut, responses=ERRORS)
async def fix_plate(body: FixPlateIn, me: Me, db: DB) -> FixPlateOut:
    """The smallest change of amounts with which a catalogue meal passes every check, or why there is none."""
    ctx = await _context(db, me.user_id, _day(body.local_time))
    r = await plate.fix_meal(db, body.catalogue_meal_id, ctx, *_tools())
    if r is None:
        raise ApiError(404, "not_found", "This meal is not in the catalogue.")
    return FixPlateOut(
        status=r.status, twin_version=ctx.version, catalogue_meal_id=r.meal.meal_id, meal=r.meal.name,
        items=_items(r.meal.items), problems=r.problems, checks=_checks(r.before), message=r.message, tried=r.tried,
        changes=[
            PlateChangeOut(name=c.name, from_grams=float(c.from_grams), to_grams=float(c.to_grams)) for c in r.changes
        ],
        changed_items=_items(r.after.items) if r.after else [], changed_totals=_totals(r.after) if r.after else None,
        changed_checks=_checks(r.checks or []), notes=list(r.notes),
    )  # fmt: skip


@router.get("/kitchen", response_model=KitchenOut, responses=ERRORS)
async def kitchen(me: Me, db: DB) -> KitchenOut:
    """Every food the catalogue's recipes use, once."""
    foods = plate.kitchen(await CataloguePlanner().candidates(db))
    return KitchenOut(foods=[KitchenFoodOut.model_validate(f, from_attributes=True) for f in foods])


@router.post("/cook", response_model=CookOut, responses=ERRORS)
async def cook(body: CookIn, me: Me, db: DB) -> CookOut:
    """Meals the ticked foods are enough for, meals one ingredient short, and those a check keeps out."""
    ctx = await _context(db, me.user_id, _day(body.local_time), body.meal_type)
    catalogue = await CataloguePlanner().candidates(db)
    r = await asyncio.to_thread(plate.cook, catalogue, frozenset(body.have), ctx, *_tools())

    def show(rows: list[plate.Cookable]) -> list[CookMealOut]:
        return [
            CookMealOut(
                catalogue_meal_id=x.meal.meal_id, name=x.meal.name, name_ar=x.meal.name_ar,
                meal_types=list(x.meal.meal_types), items=_items(x.meal.items), totals=_totals(x.meal),
                missing=x.missing, checks=_checks(x.checks), reason=x.reason,
            )
            for x in rows
        ]  # fmt: skip

    return CookOut(
        twin_version=ctx.version, ready=show(r.ready), almost=show(r.almost), blocked=show(r.blocked),
        message=r.message, fix=r.fix,
    )  # fmt: skip
