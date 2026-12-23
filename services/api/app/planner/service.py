"""Week meal plan and shopping list (extra feature after INC-08).

Every slot of the plan (a day and a meal type) goes through the same coordinator as one suggestion: dietary rules,
allergies, medicines, the clinical limits and the ranking. Nothing is relaxed for a plan.

- Each planned day starts empty: the limits of a slot count the meals planned before it that day, not logged meals.
- A meal is not planned twice on one day, and meals not yet in this plan are tried first. Only when none of them passes
  is a meal repeated, rather than leaving the slot empty. This only orders the meals; every check still runs.
- When the obstacle is the person's own record (for example allergies not filled in), every slot would end the same
  way, so the plan stops and says what is missing, like a single suggestion does.
- The whole plan is read from one twin version; if the twin changes while it runs, the plan is made again.

The shopping list only adds up the grams of the planned meals. Those are the amounts in the meal as eaten (some
catalogue foods are cooked weights), so the list says so instead of guessing raw weights.
"""

import asyncio
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import MealPlan
from app.kg.bridge import get_kg
from app.nutrition.calculator import Total, totals
from app.nutrition.nutrients import CORE
from app.recommend.coordinator import Coordinator, Outcome
from app.recommend.interfaces import Candidate, Context
from app.recommend.roles import RANKING_VERSION, CataloguePlanner, LifestyleContext, PreferenceRules, RuleSafetyChecker
from app.recommend.service import ENGINE_VERSION, load_context
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin, latest_state

PLAN_VERSION = "week-plan-2"  # 2: no repeats while another meal passes
MEAL_TYPES = ("breakfast", "lunch", "dinner")
VARIETY_DAYS = 2
SHOWN = ("energy_kcal", "protein", "fibre", "sodium")
MAX_REPLANS = 3
STOPS = ("NEEDS_INFORMATION", "INCOMPLETE")


def add(a: Mapping[str, Total], b: Mapping[str, Total]) -> dict[str, Total]:
    """The sum of two sets of totals. A part that is unknown stays unknown (its foods are listed), never zero."""
    out = {}
    for k in a.keys() | b.keys():
        x, y = a.get(k, Total(k)), b.get(k, Total(k))
        values = [v for v in (x.value, y.value) if v is not None]
        out[k] = Total(k, sum(values, Decimal(0)) if values else None, [*x.missing, *y.missing])
    return out


def _meal(c: Candidate) -> dict[str, Any]:
    return {
        "catalogue_meal_id": str(c.meal_id), "name": c.name, "name_ar": c.name_ar, "reviewed": c.reviewed,
        "items": [
            {"food_id": str(i.food_id), "name": i.name, "grams": float(i.grams), "fdc_id": i.fdc_id,
             "food_name": i.fdc_name, "category": i.category}
            for i in c.items
        ],
        "nutrients": [c.totals[k].as_dict() for k in SHOWN],
    }  # fmt: skip


def _slot(meal_type: str, out: Outcome) -> dict[str, Any]:
    checks = out.run.checks if out.run else []
    return {
        "meal_type": meal_type,
        "status": "RELEASED" if out.pick else out.status,
        "meal": _meal(out.pick) if out.pick else None,
        "checks": [{"check_type": c.check_type, "result": c.result, "text": c.text} for c in checks],
        "reasons": [r.text for r in out.reasons],
        "message": out.message or None,
    }


def plan(
    coordinator: Coordinator, candidates: Sequence[Candidate], base: Context, start: date, days: int,
    meal_types: Sequence[str],
) -> tuple[list[dict[str, Any]], Outcome | None]:  # fmt: skip
    """Pure: the same twin version and catalogue always give the same plan. Returns the days, or the stop."""
    out_days: list[dict[str, Any]] = []
    planned: list[set[uuid.UUID]] = []  # meal ids per planned day
    for n in range(days):
        day = start + timedelta(days=n)
        so_far, eaten, today = totals([], CORE), 0, set[uuid.UUID]()
        recent = set(base.recent).union(*planned[-VARIETY_DAYS:]) if planned else set(base.recent)
        slots = []
        for meal_type in meal_types:
            ctx = replace(
                base,
                local_date=day,
                meal_type=meal_type,
                today=so_far,
                today_meals=eaten,
                recent=frozenset(recent | today),
            )
            used = today.union(*planned)
            for skip in dict.fromkeys((frozenset(used), frozenset(today))):
                out = coordinator.select(candidates, replace(ctx, offered=skip))
                if out.pick is not None or out.status in STOPS:
                    break
            if out.pick is None and out.status in STOPS:
                return out_days, out
            slots.append(_slot(meal_type, out))
            if out.pick is not None:
                so_far, eaten = add(so_far, out.pick.totals), eaten + 1
                today.add(out.pick.meal_id)
        planned.append(today)
        out_days.append({"date": day.isoformat(), "slots": slots, "nutrients": [so_far[k].as_dict() for k in SHOWN]})
    return out_days, None


def shopping(days: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Every food of the planned meals with its grams added up, grouped by FDC category."""
    rows: dict[str, dict[str, Any]] = {}
    for d in days:
        for s in d["slots"]:
            for i in (s["meal"] or {}).get("items", []):
                row = rows.setdefault(
                    i["food_id"],
                    {"food_id": i["food_id"], "name": i["name"], "food_name": i["food_name"], "category": i["category"],
                     "grams": 0.0, "meals": 0},
                )  # fmt: skip
                row["grams"] = round(row["grams"] + i["grams"], 1)
                row["meals"] += 1
    return sorted(rows.values(), key=lambda r: (r["category"] or "~", r["name"].lower()))


async def make_plan(db: AsyncSession, plan_id: uuid.UUID) -> str:
    """Take one queued plan to its final status."""
    p = await db.get(MealPlan, plan_id, with_for_update=True)
    if p is None or p.status != "queued":
        await db.rollback()
        return "skipped"
    await db.commit()
    request = dict(p.request)
    evidence, dri = KnowledgeEvidence(get_kg()), get_dri()
    coordinator = Coordinator(RuleSafetyChecker(evidence, dri), PreferenceRules(dri), LifestyleContext(dri))
    candidates = await CataloguePlanner().candidates(db)
    start = date.fromisoformat(request["start_date"])

    for _ in range(MAX_REPLANS):
        base = await load_context(db, p.user_id, {"local_date": request["start_date"]})
        await db.commit()  # nothing is held while the rules run
        days, stop = await asyncio.to_thread(
            plan,
            coordinator,
            candidates,
            base,
            start,
            request["days"],
            request["meal_types"],
        )
        state = await latest_state(db, (await get_twin(db, p.user_id)).twin_id)
        if state is None or state.version != base.version:
            continue  # the twin changed while the plan was made: make it again on the new version
        p.state_id = base.state_id
        p.engine = {
            "plan": PLAN_VERSION, "safety_engine": ENGINE_VERSION, "ranking": RANKING_VERSION,
            "knowledge_graph": evidence.version, "twin_version": base.version, "language_model": None,
        }  # fmt: skip
        if stop is not None:
            p.status, p.fix = "needs_information", stop.fix
            p.message = f"{stop.message} The plan stops here, because every meal would end the same way."
        else:
            p.status, p.days, p.shopping = "done", days, shopping(days)
            empty = sum(1 for d in days for s in d["slots"] if s["meal"] is None)
            p.message = (
                f"{empty} meal{'s' if empty != 1 else ''} could not be planned; the reasons are shown."
                if empty
                else None
            )
        await db.commit()
        return p.status
    p.status, p.message = "failed", "Your record kept changing while the plan was made. Nothing was lost; try again."
    await db.commit()
    return p.status
