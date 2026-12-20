"""A dietitian's decision on a suggestion (UC23, FR37).

The decision never holds a suggestion back and never changes it: the user already has it, and both stay readable. A
revised meal is a new candidate. It is built from foods the knowledge graph knows, gets its numbers from FoodData
Central, and goes through the same rules as every suggestion. A dietitian cannot overrule a check: a revised meal that
does not pass all of them is not sent.
"""

import asyncio
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.errors import ApiError
from app.db.models import Dietitian, ProfessionalReview, Recommendation, SharingPermission
from app.kg.bridge import get_kg
from app.nutrition.calculator import Item, totals
from app.nutrition.nutrients import CORE
from app.nutrition.service import per_100g
from app.recommend.coordinator import Outcome
from app.recommend.interfaces import Candidate, Context
from app.recommend.roles import (
    CataloguePlanner,
    LifestyleContext,
    PreferenceRules,
    RuleSafetyChecker,
    TwinVersionGuard,
    vitamin_k,
)
from app.recommend.service import load_context, store
from app.safety.checks import OK
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin

MAX_ITEMS = 20


class RevisedItemIn(BaseModel):
    food_id: uuid.UUID
    grams: Decimal = Field(gt=0, le=2000, decimal_places=1)


class RevisedMealIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    items: list[RevisedItemIn] = Field(min_length=1, max_length=MAX_ITEMS)


class ReviewIn(BaseModel):
    decision: Literal["approve", "revise", "reject"]
    reason: str = Field(min_length=3, max_length=1000, description="The user reads this")
    meal: RevisedMealIn | None = Field(default=None, description='Only with "revise"')

    @model_validator(mode="after")
    def _meal_with_revise(self) -> "ReviewIn":
        self.reason = self.reason.strip()
        if len(self.reason) < 3:
            raise ValueError("Give a reason. The person will read it.")
        if (self.decision == "revise") != (self.meal is not None):
            raise ValueError("Give the revised meal with a revision, and only then.")
        return self


async def build_meal(
    db: AsyncSession, catalogue: Sequence[Candidate], name: str, foods: Sequence[tuple[uuid.UUID, Decimal]],
    base: Mapping[str, Any], author: str,
) -> Candidate:  # fmt: skip
    """The revised meal in the shape the checks read. Only foods with a record in the graph can be used."""
    known = {i.food_id: i for c in catalogue for i in c.items}
    if len({f for f, _ in foods}) != len(foods):
        raise ApiError(422, "validation_error", "Each food can appear once. Add the grams together.", "meal")
    if any(f not in known for f, _ in foods):
        raise ApiError(422, "unknown_food", "One of the foods is not in the list, so it cannot be checked.", "meal")
    items = tuple(replace(known[f], grams=grams) for f, grams in foods)
    values = await per_100g(db, [i.food_id for i in items])
    calc = [Item(i.name, i.grams, values.get(i.food_id, {})) for i in items]
    return Candidate(
        meal_id=uuid.uuid4(), slug="revised", name=name, name_ar=None, cuisine=base.get("cuisine"),
        meal_types=tuple(base.get("meal_types", [])), tags=(), cost_level=None, reviewed=True,
        source=f"Revised by {author}", items=items, totals=totals(calc, CORE), vitamin_k=vitamin_k(calc),
        in_catalogue=False,
    )  # fmt: skip


async def _revise(
    db: AsyncSession, rec: Recommendation, body: RevisedMealIn, original: Mapping[str, Any], author: str
) -> Recommendation:
    """Store the revised meal as a new suggestion, or refuse it with the reasons. Uses today's twin, locked, so the
    twin cannot change between the checks and the release (FR39)."""
    await get_twin(db, rec.user_id, lock=True)
    asked = dict((rec.model_config_used or {})["request"])
    request = {
        "local_date": asked["local_date"], "meal_type": asked.get("meal_type"),
        "revision_of": str(rec.recommendation_id),
    }  # fmt: skip
    ctx: Context = await load_context(db, rec.user_id, request)
    catalogue = await CataloguePlanner().candidates(db)
    meal = await build_meal(
        db, catalogue, body.name.strip(), [(i.food_id, i.grams) for i in body.items], original, author
    )
    evidence, dri = KnowledgeEvidence(get_kg()), get_dri()
    checker, rules = RuleSafetyChecker(evidence, dri), PreferenceRules(dri)

    pool = [meal, *catalogue]  # the rule reader learns its words from the foods in the pool
    reasons = [f'Their dietary rule "{r}" cannot be applied.' for r in rules.unusable_rules(ctx, pool)]
    reasons += [
        x.reason for x in rules.exclude([meal, *catalogue], ctx)[1]
        if x.candidate.meal_id == meal.meal_id and x.outcome == "RULE_EXCLUDED"
    ]  # fmt: skip
    run, verdict = await asyncio.to_thread(checker.validate, meal, ctx)
    guard = await TwinVersionGuard().check(db, ctx)
    reasons += [c.text for c in [*run.checks, guard] if c.result not in OK]
    if reasons or verdict != "RELEASED":
        raise ApiError(
            409, "revision_blocked", "This meal did not pass every check, so it was not sent. " + " ".join(reasons),
            "meal",
        )  # fmt: skip

    row = Recommendation(
        recommendation_id=uuid.uuid4(), user_id=rec.user_id, state_id=ctx.state_id, status="REQUESTED",
        model_config_used={"request": request},
    )  # fmt: skip
    db.add(row)
    await db.flush()
    out = Outcome(
        "RELEASED", pick=meal, checked=meal, run=run,
        roles=[
            ("lifestyle_advisor", "done", LifestyleContext(dri).context(ctx)),
            ("final_validator", "released", {"checks_run": len(run.checks) + 1}),
        ],
    )  # fmt: skip
    await store(db, row, ctx, out, guard, [], evidence.version)
    return row


async def decide(
    db: AsyncSession, dietitian: Dietitian, permission: SharingPermission, rec: Recommendation,
    original: Mapping[str, Any], body: ReviewIn,
) -> ProfessionalReview:  # fmt: skip
    """Caller holds the permission and the recommendation locked and has checked that no review exists."""
    if body.decision == "approve" and rec.status == "OUTDATED":
        raise ApiError(409, "outdated", "This suggestion is outdated, so it cannot be approved. Revise or reject it.")
    revised = None
    if body.meal is not None:
        revised = await _revise(db, rec, body.meal, original, dietitian.name)
    review = ProfessionalReview(
        review_id=uuid.uuid4(), recommendation_id=rec.recommendation_id, dietitian_id=dietitian.dietitian_id,
        permission_id=permission.permission_id, reviewer_name=dietitian.name,
        reviewer_license=dietitian.license_number, decision=body.decision, reason=body.reason,
        revised_recommendation_id=revised.recommendation_id if revised else None,
    )  # fmt: skip
    db.add(review)
    await db.flush()
    await db.refresh(review)
    return review


def asked_for(rec: Recommendation) -> date:
    return date.fromisoformat((rec.model_config_used or {})["request"]["local_date"])
