"""Week meal plan and shopping list: make a plan, read it, list the latest ones."""

import asyncio
import logging
import uuid
from datetime import date, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import select

from app.auth.deps import DB, Me
from app.common.errors import ApiError, ErrorBody
from app.common.idempotency import require_idempotency_key, run_once
from app.core.config import get_settings
from app.db.models import MealPlan, TwinState
from app.jobs import queue
from app.nutrition.schemas import NutrientOut
from app.planner.service import MEAL_TYPES
from app.recommend.router import _day
from app.twin.service import get_twin, latest_state

log = logging.getLogger("humantwin.planner")
router = APIRouter(prefix="/api/v1/plans", tags=["plans"])
ERRORS: dict[int | str, dict[str, Any]] = {c: {"model": ErrorBody} for c in (400, 401, 404, 409, 422)}

MealType = Literal["breakfast", "lunch", "dinner"]
ALL_TYPES: tuple[MealType, ...] = ("breakfast", "lunch", "dinner")


class PlanIn(BaseModel):
    local_time: AwareDatetime = Field(description="The device's time: the plan starts the next day by default")
    start_date: date | None = Field(default=None, description="First planned day; today or later")
    days: int = Field(default=7, ge=1, le=7)
    meal_types: list[MealType] = Field(default_factory=lambda: list(ALL_TYPES), min_length=1, max_length=3)


class PlanItemOut(BaseModel):
    food_id: uuid.UUID
    name: str
    grams: float
    fdc_id: str
    food_name: str
    category: str | None


class PlanMealOut(BaseModel):
    catalogue_meal_id: uuid.UUID
    name: str
    name_ar: str | None
    reviewed: bool
    items: list[PlanItemOut]
    nutrients: list[NutrientOut]


class PlanCheckOut(BaseModel):
    check_type: str
    result: Literal["PASSED", "FAILED", "UNRESOLVED", "NOT_APPLICABLE", "ERROR"]
    text: str


class PlanSlotOut(BaseModel):
    meal_type: MealType
    status: str = Field(description="RELEASED when a meal passed every check; otherwise why no meal is planned")
    meal: PlanMealOut | None
    checks: list[PlanCheckOut]
    reasons: list[str] = Field(description="Why this meal was ranked first among the allowed ones")
    message: str | None


class PlanDayOut(BaseModel):
    date: date
    slots: list[PlanSlotOut]
    nutrients: list[NutrientOut] = Field(
        description="The planned meals of the day added up; unknown parts stay unknown"
    )


class ShoppingRowOut(BaseModel):
    food_id: uuid.UUID
    name: str
    food_name: str = Field(description="The FoodData Central food")
    category: str | None
    grams: float = Field(description="Grams in the planned meals as eaten (some are cooked weights)")
    meals: int


class PlanOut(BaseModel):
    plan_id: uuid.UUID
    status: Literal["queued", "done", "needs_information", "failed"]
    start_date: date
    days_requested: int
    meal_types: list[MealType]
    twin_version: int
    current_twin_version: int
    outdated: bool = Field(description="The twin changed after the plan was made: make a new one")
    days: list[PlanDayOut]
    shopping: list[ShoppingRowOut]
    message: str | None
    fix: str | None
    engine: dict[str, Any] | None
    created_at: datetime


async def _out(db: DB, p: MealPlan) -> PlanOut:
    version = int(await db.scalar(select(TwinState.version).where(TwinState.state_id == p.state_id)) or 0)
    state = await latest_state(db, (await get_twin(db, p.user_id)).twin_id)
    current = state.version if state else version
    return PlanOut(
        plan_id=p.plan_id, status=p.status, start_date=date.fromisoformat(p.request["start_date"]),
        days_requested=p.request["days"], meal_types=p.request["meal_types"], twin_version=version,
        current_twin_version=current, outdated=p.status == "done" and current != version,
        days=[PlanDayOut.model_validate(d) for d in p.days or []],
        shopping=[ShoppingRowOut.model_validate(r) for r in p.shopping or []],
        message=p.message, fix=p.fix, engine=p.engine, created_at=p.created_at,
    )  # fmt: skip


@router.post("", status_code=202, response_model=PlanOut, responses=ERRORS)
async def make(body: PlanIn, me: Me, db: DB, key: str = Depends(require_idempotency_key)) -> PlanOut:
    """Plan up to 7 days of meals. Queues the work; poll GET /plans/{id} until the status is not "queued"."""
    today = date.fromisoformat(_day(body.local_time))
    start = body.start_date or today + timedelta(days=1)
    if start < today or start > today + timedelta(days=14):
        raise ApiError(422, "validation_error", "A plan starts today or within the next two weeks.", "start_date")
    kinds = [m for m in MEAL_TYPES if m in body.meal_types]
    request = {"start_date": start.isoformat(), "days": body.days, "meal_types": kinds}

    async def work() -> PlanOut:
        prior = await db.scalar(select(MealPlan).where(MealPlan.user_id == me.user_id, MealPlan.request_id == key))
        if prior is not None:
            return await _out(db, prior)
        state = await latest_state(db, (await get_twin(db, me.user_id)).twin_id)
        if state is None:
            raise ApiError(
                409, "profile_needed", "Fill in your profile first, so there is something to check meals against."
            )
        p = MealPlan(
            plan_id=uuid.uuid4(), user_id=me.user_id, state_id=state.state_id, request_id=key, request=request,
            status="queued",
        )  # fmt: skip
        db.add(p)
        await db.commit()  # the worker must see the row
        try:
            await asyncio.to_thread(
                queue.enqueue, "app.planner.job.run_plan", str(p.plan_id), get_settings().plan_timeout_s + 10,
                plan_id=str(p.plan_id),
            )  # fmt: skip
        except Exception:
            log.exception("enqueue failed")
            p.status, p.message = "failed", "The planning service is not reachable. Try again in a moment."
            await db.commit()
        await db.refresh(p)
        return await _out(db, p)

    return await run_once(
        db, user_id=me.user_id, endpoint="POST /plans", key=key, payload=request, model=PlanOut, work=work
    )


@router.get("", response_model=list[PlanOut], responses=ERRORS)
async def latest(me: Me, db: DB, limit: int = Query(default=1, ge=1, le=10)) -> list[PlanOut]:
    """The newest plans first."""
    rows = await db.scalars(
        select(MealPlan).where(MealPlan.user_id == me.user_id).order_by(MealPlan.created_at.desc()).limit(limit)
    )
    return [await _out(db, p) for p in rows.all()]


@router.get("/{plan_id}", response_model=PlanOut, responses=ERRORS)
async def read(plan_id: uuid.UUID, me: Me, db: DB) -> PlanOut:
    p = await db.get(MealPlan, plan_id)
    if p is None or p.user_id != me.user_id:
        raise ApiError(404, "plan_not_found", "This plan does not exist.")
    return await _out(db, p)
