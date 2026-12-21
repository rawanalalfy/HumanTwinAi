"""Vitamin K steadiness (extra feature after INC-08): for people whose medicine label names vitamin K in food.

What it shows and what it never does:
- It applies only when a recorded medicine has a label statement about vitamin K in food (the same graph query as
  rule VK1). The statement is quoted from the label with its link; the app adds no advice of its own.
- Each day's vitamin K is added up from FoodData Central values of the logged foods. A food without a value leaves the
  day "at least" (incomplete) and is named; a day with no meals is unknown, never zero.
- "High" for one meal is the food-label level (a share of the Daily Value), the level rule VK1 already uses. It is not a
  clinical limit, and there is no daily target: the app never says how much to eat or to change a medicine (NFR04).
"""

import asyncio
import statistics
import uuid
from collections import defaultdict
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, BaseModel, Field

from app.auth.deps import DB, Me
from app.common.errors import ErrorBody
from app.db.models import Meal
from app.kg.bridge import get_kg
from app.nutrition.calculator import Item, item_amount, totals
from app.nutrition.intake import calc_items, current_meals, items_by_meal
from app.recommend.router import _day
from app.safety import checks
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin, latest_state

router = APIRouter(prefix="/api/v1/progress/vitamin-k", tags=["progress"])
ERRORS: dict[int | str, dict[str, Any]] = {c: {"model": ErrorBody} for c in (401, 422)}


class LabelOut(BaseModel):
    medication: str
    text: str = Field(description="The label's own words")
    source_url: str


class MealVkOut(BaseModel):
    meal_id: uuid.UUID
    meal_type: str | None
    value: float | None
    complete: bool
    top_food: str | None = Field(description="The food with the most vitamin K in this meal")
    high: bool = Field(description="At or above the food-label level for one meal")


class DayVkOut(BaseModel):
    date: date
    meals: list[MealVkOut]
    value: float | None = Field(description="Null when no meal is logged: unknown, not zero")
    complete: bool
    missing_from: list[str]


class LevelOut(BaseModel):
    high: float
    unit: str
    name: str
    url: str


class SpreadOut(BaseModel):
    days_counted: int = Field(description="Days with meals whose vitamin K is fully known")
    lowest: float | None
    highest: float | None
    median: float | None


class VitaminKOut(BaseModel):
    applies: bool
    reason: str | None = Field(description="Why the tracker is not shown, when it does not apply")
    labels: list[LabelOut]
    unit: str
    level: LevelOut | None
    days: list[DayVkOut] = Field(description="Oldest first")
    spread: SpreadOut


@router.get("", response_model=VitaminKOut, responses=ERRORS)
async def vitamin_k(
    me: Me, db: DB, local_time: Annotated[AwareDatetime, Query()], days: Annotated[int, Query(ge=7, le=28)] = 14
) -> VitaminKOut:
    today = date.fromisoformat(_day(local_time))
    level = get_dri().label_level("vitamin_k")
    unit = level.unit if level else "µg"
    out = VitaminKOut(
        applies=False, reason=None, labels=[], unit=unit, days=[], spread=SpreadOut(days_counted=0, lowest=None,
        highest=None, median=None),
        level=LevelOut(high=level.high, unit=level.unit, name=level.name, url=level.url) if level else None,
    )  # fmt: skip
    state = await latest_state(db, (await get_twin(db, me.user_id)).twin_id)
    meds = checks.active_medicines(state.snapshot, today) if state else []
    if not meds:
        out.reason = "None of your recorded medicines is taken now, so there is no label to follow."
        return out
    evidence = KnowledgeEvidence(get_kg())
    # The graph request needs one food; only its medicine part (the confirmed products) is read here.
    probe = [checks.Ingredient("water", None, status="unknown")]
    body, _ = checks.payload(probe, state.snapshot if state else {}, meds[: checks.MAX_KG_MEDICINES])
    kg, error = await asyncio.to_thread(evidence.ask, body)
    if kg is None:
        out.reason = error or "The knowledge graph did not answer, so the labels could not be read."
        return out
    labels, _ = await asyncio.to_thread(evidence.vitamin_k_labels, kg)
    if not labels:
        out.reason = "No label of your recorded medicines says that vitamin K in food may affect it."
        return out
    out.applies = True
    out.labels = [LabelOut(medication=x["medication"], text=x["text"], source_url=x["source_url"]) for x in labels]

    start = today - timedelta(days=days - 1)
    meals = (
        await db.scalars(
            current_meals(me.user_id).where(Meal.local_date >= start, Meal.local_date <= today).order_by(Meal.meal_time)
        )
    ).all()
    by_meal = await items_by_meal(db, [m.meal_id for m in meals])
    flat = [fi for m in meals for fi in by_meal.get(m.meal_id, [])]
    calc = dict(zip([id(fi) for fi in flat], await calc_items(db, flat), strict=True))
    per_day: dict[date, list[tuple[Any, list[Item]]]] = defaultdict(list)
    for m in meals:
        if m.local_date is not None:
            per_day[m.local_date].append((m, [calc[id(fi)] for fi in by_meal.get(m.meal_id, [])]))
    known: list[float] = []
    for n in range(days):
        d = start + timedelta(days=n)
        rows, every = [], []
        for m, items in per_day.get(d, []):
            t = totals(items, ("vitamin_k",))["vitamin_k"]
            amounts = [(i.label, item_amount(i, "vitamin_k")) for i in items]
            top = max((a for a in amounts if a[1] is not None), key=lambda a: a[1], default=None)  # type: ignore[arg-type,return-value]
            value = None if t.value is None else float(t.value)
            rows.append(
                MealVkOut(
                    meal_id=m.meal_id, meal_type=m.meal_type, value=None if value is None else round(value, 1),
                    complete=t.complete, top_food=top[0] if top and top[1] else None,
                    high=bool(level and value is not None and value >= level.high),
                )
            )  # fmt: skip
            every += items
        if not rows:
            out.days.append(DayVkOut(date=d, meals=[], value=None, complete=False, missing_from=[]))
            continue
        t = totals(every, ("vitamin_k",))["vitamin_k"]
        value = None if t.value is None else round(float(t.value), 1)
        out.days.append(DayVkOut(date=d, meals=rows, value=value, complete=t.complete, missing_from=t.missing))
        if t.complete and value is not None:
            known.append(value)
    if known:
        out.spread = SpreadOut(
            days_counted=len(known), lowest=min(known), highest=max(known), median=round(statistics.median(known), 1)
        )
    return out
