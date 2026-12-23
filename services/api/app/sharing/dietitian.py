"""The dietitian's side (UC23, FR36, FR37, NFR07): accept a code, read what is shared, review suggestions.

Read-only apart from the review. Every endpoint checks the permission and its scope in the database first.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ratelimit
from app.auth.deps import DB, CurrentUser, Me, require_role
from app.common.errors import ApiError, ErrorBody
from app.common.idempotency import require_idempotency_key, run_once
from app.db.models import AgentResult, Dietitian, ProfessionalReview, Recommendation, SharingInvite, SharingPermission
from app.db.models import User as UserRow
from app.meals.router import MealOut, list_meals
from app.nutrition.schemas import TotalsOut
from app.profile.router import load_profile
from app.profile.schemas import ProfileOut
from app.recommend.roles import CataloguePlanner
from app.recommend.router import RecommendationOut, recommendation_out
from app.records.daily import RecordOut, list_records
from app.records.medications import MedicationOut, list_medications
from app.sharing.permissions import Scope, audit, my_dietitian, not_shared, permission_for
from app.sharing.review import ReviewIn, decide
from app.sharing.router import end

router = APIRouter(prefix="/api/v1/dietitian", tags=["dietitian"], dependencies=[require_role("dietitian")])
ERRORS: dict[int | str, dict[str, Any]] = {c: {"model": ErrorBody} for c in (400, 401, 403, 404, 409, 422, 429)}
LISTED = 50


class DietitianOut(BaseModel):
    name: str
    email: str
    license_number: str | None


class AcceptIn(BaseModel):
    code: str = Field(min_length=10, max_length=20, examples=["ABCDE-23456"])


class PatientOut(BaseModel):
    patient_id: uuid.UUID
    name: str
    scopes: list[Scope]
    shared_since: datetime
    waiting: int = Field(description="Suggestions without a review; 0 when suggestions are not shared")


class QueueItemOut(BaseModel):
    patient_id: uuid.UUID
    patient_name: str
    recommendation_id: uuid.UUID
    meal: str | None = Field(description="Null when no meal passed the checks (status WITHHELD)")
    message: str | None = Field(default=None, description="Why no meal was released")
    meal_type: str | None
    local_date: date
    status: str
    created_at: datetime


class SharedProfileOut(BaseModel):
    """The shared part of the profile: no email address and no location."""

    profile: ProfileOut


class IngredientOut(BaseModel):
    food_id: uuid.UUID
    name: str
    category: str | None
    usual_grams: float = Field(description="The portion in the first catalogue meal that has it")


class PatientMealOut(BaseModel):
    meal_id: uuid.UUID
    meal_time: datetime
    local_date: date | None
    meal_type: str | None
    source: str
    items: list["PatientMealItemOut"]
    totals: TotalsOut


class PatientMealItemOut(BaseModel):
    name: str
    grams: float


async def _patient(
    db: AsyncSession, me: CurrentUser, patient_id: uuid.UUID, scope: Scope
) -> tuple[CurrentUser, SharingPermission]:
    """The check every read goes through. Returns the identity whose records may be read, for this scope only."""
    permission = await permission_for(db, await my_dietitian(db, me), patient_id, scope)
    audit(db, me.user_id, f"dietitian_read:{scope}", f"user:{patient_id}")
    await db.commit()
    return CurrentUser(user_id=patient_id, role="user", session_id=me.session_id), permission


WITHHELD_DAYS = 14  # an older request without a meal helps nobody any more


def _shown() -> Any:
    """What the "recommendations" part covers: suggestions with a meal, and requests every meal was withheld from.
    When a person only asked for one more option, they still have the first meal, so that is not listed."""
    request = Recommendation.model_config_used["request"]
    return or_(
        Recommendation.status.in_(("RELEASED", "OUTDATED")),
        and_(Recommendation.status == "WITHHELD", request["alternative_to"].astext.is_(None)),
    )


def _waiting(dietitian_id: uuid.UUID) -> Any:
    """Suggestions of everybody who shares them now, without a review: those with a meal, and recent requests where
    no meal passed. A dietitian's own revision is not asked about again."""
    return (
        select(Recommendation, UserRow.name)
        .join(SharingPermission, SharingPermission.user_id == Recommendation.user_id)
        .join(UserRow, UserRow.user_id == Recommendation.user_id)
        .outerjoin(ProfessionalReview, ProfessionalReview.recommendation_id == Recommendation.recommendation_id)
        .where(
            SharingPermission.dietitian_id == dietitian_id,
            SharingPermission.status == "active",
            SharingPermission.scopes.contains(["recommendations"]),
            _shown(),
            or_(
                Recommendation.status != "WITHHELD",
                Recommendation.created_at >= datetime.now(UTC) - timedelta(days=WITHHELD_DAYS),
            ),
            ProfessionalReview.review_id.is_(None),
            Recommendation.model_config_used["request"]["revision_of"].astext.is_(None),
        )
    )


@router.get("/me", response_model=DietitianOut, responses=ERRORS)
async def whoami(me: Me, db: DB) -> DietitianOut:
    d = await my_dietitian(db, me)
    return DietitianOut(name=d.name, email=d.email, license_number=d.license_number)


@router.post("/invites/accept", status_code=201, response_model=PatientOut, responses=ERRORS)
async def accept(body: AcceptIn, me: Me, db: DB, key: str = Depends(require_idempotency_key)) -> PatientOut:
    """Use a code from a patient. A wrong, used, cancelled or expired code and a code made for another address all give
    the same answer."""
    await ratelimit.limit_user("invite", me.user_id, 10)
    code = body.code.strip().upper().replace(" ", "")
    if "-" not in code:
        code = f"{code[:5]}-{code[5:]}"

    async def work() -> PatientOut:
        d = await my_dietitian(db, me)
        row = await db.scalar(select(SharingInvite).where(SharingInvite.code == code).with_for_update())
        now = datetime.now(UTC)
        usable = row is not None and row.accepted_at is None and row.cancelled_at is None and row.expires_at > now
        if row is None or not usable or row.email != d.email:
            text = "This code does not work. Check it, and that it was made for your email address."
            raise ApiError(404, "code_not_valid", text, "code")
        row.accepted_at = now
        before = await db.scalar(
            select(SharingPermission).where(
                SharingPermission.user_id == row.user_id, SharingPermission.dietitian_id == d.dietitian_id,
                SharingPermission.status == "active",
            ).with_for_update()
        )  # fmt: skip
        if before is not None:  # a new code from somebody who already shares: the newest choice counts
            end(before)
            await db.flush()
        permission = SharingPermission(
            permission_id=uuid.uuid4(), user_id=row.user_id, dietitian_id=d.dietitian_id, status="active",
            scopes=list(row.scopes), granted_at=now,
        )  # fmt: skip
        db.add(permission)
        await db.flush()
        audit(db, me.user_id, "sharing_accepted", f"permission:{permission.permission_id}")
        return (await _patients(db, d, only=row.user_id))[0]

    return await run_once(
        db, user_id=me.user_id, endpoint="POST /dietitian/invites/accept", key=key, payload={"code": code},
        model=PatientOut, work=work,
    )  # fmt: skip


async def _patients(db: AsyncSession, d: Dietitian, only: uuid.UUID | None = None) -> list[PatientOut]:
    query = (
        select(SharingPermission, UserRow.name)
        .join(UserRow, UserRow.user_id == SharingPermission.user_id)
        .where(SharingPermission.dietitian_id == d.dietitian_id, SharingPermission.status == "active")
        .order_by(UserRow.name)
    )
    if only is not None:
        query = query.where(SharingPermission.user_id == only)
    rows = (await db.execute(query)).all()
    waiting: dict[uuid.UUID, int] = {}
    for rec, _ in (await db.execute(_waiting(d.dietitian_id))).all():
        waiting[rec.user_id] = waiting.get(rec.user_id, 0) + 1
    return [
        PatientOut(
            patient_id=p.user_id, name=name, scopes=p.scopes, shared_since=p.granted_at,
            waiting=waiting.get(p.user_id, 0),
        )
        for p, name in rows
    ]  # fmt: skip


@router.get("/patients", response_model=list[PatientOut], responses=ERRORS)
async def patients(me: Me, db: DB) -> list[PatientOut]:
    """Everybody who shares something with this dietitian now."""
    return await _patients(db, await my_dietitian(db, me))


@router.get("/queue", response_model=list[QueueItemOut], responses=ERRORS)
async def queue(me: Me, db: DB) -> list[QueueItemOut]:
    """Suggestions nobody has reviewed yet, newest first. The people already have them: a review delays nothing."""
    d = await my_dietitian(db, me)
    rows = (await db.execute(_waiting(d.dietitian_id).order_by(Recommendation.created_at.desc()).limit(LISTED))).all()
    meals = await _results(db, [r.recommendation_id for r, _ in rows])
    return [
        QueueItemOut(
            patient_id=r.user_id, patient_name=name, recommendation_id=r.recommendation_id,
            meal=meals.get(r.recommendation_id, {}).get("name"), message=r.withhold_reason,
            meal_type=r.model_config_used["request"].get("meal_type"),
            local_date=r.model_config_used["request"]["local_date"], status=r.status, created_at=r.created_at,
        )
        for r, name in rows
    ]  # fmt: skip


async def _results(db: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
    """The meal each suggestion showed."""
    rows = await db.execute(
        select(AgentResult.recommendation_id, AgentResult.payload).where(
            AgentResult.recommendation_id.in_(ids), AgentResult.role == "coordinator"
        )
    )
    return {rid: payload["meal"] for rid, payload in rows.all() if payload and payload.get("meal")}


@router.get("/ingredients", response_model=list[IngredientOut], responses=ERRORS)
async def ingredients(me: Me, db: DB) -> list[IngredientOut]:
    """The foods a revised meal can use: the ones the knowledge graph can check."""
    await my_dietitian(db, me)
    out: dict[uuid.UUID, IngredientOut] = {}
    for c in await CataloguePlanner().candidates(db):
        for i in c.items:
            if i.kg_id is not None:
                out.setdefault(
                    i.food_id,
                    IngredientOut(food_id=i.food_id, name=i.name, category=i.category, usual_grams=float(i.grams)),
                )
    return sorted(out.values(), key=lambda i: i.name.casefold())


@router.get("/patients/{patient_id}/profile", response_model=SharedProfileOut, responses=ERRORS)
async def patient_profile(patient_id: uuid.UUID, me: Me, db: DB) -> SharedProfileOut:
    patient, _ = await _patient(db, me, patient_id, "profile")
    profile = await load_profile(db, patient.user_id)
    return SharedProfileOut(profile=profile.model_copy(update={"email": "", "location": None}))


@router.get("/patients/{patient_id}/meals", response_model=list[PatientMealOut], responses=ERRORS)
async def patient_meals(
    patient_id: uuid.UUID, me: Me, db: DB,
    start: Annotated[date | None, Query()] = None, end: Annotated[date | None, Query()] = None,
) -> list[PatientMealOut]:  # fmt: skip
    """Confirmed meals of a period. Photos are never shared."""
    patient, _ = await _patient(db, me, patient_id, "meals")
    rows: list[MealOut] = await list_meals(patient, db, start, end)
    return [
        PatientMealOut(
            meal_id=m.meal_id, meal_time=m.meal_time, local_date=m.local_date, meal_type=m.meal_type, source=m.source,
            items=[PatientMealItemOut(name=i.name, grams=i.grams) for i in m.items], totals=m.totals,
        )
        for m in rows
    ]  # fmt: skip


@router.get("/patients/{patient_id}/daily-records", response_model=list[RecordOut], responses=ERRORS)
async def patient_records(
    patient_id: uuid.UUID, me: Me, db: DB,
    start: Annotated[date | None, Query()] = None, end: Annotated[date | None, Query()] = None,
) -> list[RecordOut]:  # fmt: skip
    patient, _ = await _patient(db, me, patient_id, "daily_records")
    return await list_records(patient, db, start, end)


@router.get("/patients/{patient_id}/medications", response_model=list[MedicationOut], responses=ERRORS)
async def patient_medications(patient_id: uuid.UUID, me: Me, db: DB) -> list[MedicationOut]:
    patient, _ = await _patient(db, me, patient_id, "medications")
    return await list_medications(patient, db)


async def _shared(db: AsyncSession, rec: Recommendation, scopes: list[str]) -> RecommendationOut:
    """A suggestion as the dietitian sees it. Daily records that went into it stay out unless they are shared too."""
    out = await recommendation_out(db, rec)
    if "daily_records" not in scopes:
        out.lifestyle = None
        out.limitations = [x for x in out.limitations if x.basis != "twin:lifestyle"]
    return out


@router.get("/patients/{patient_id}/recommendations", response_model=list[RecommendationOut], responses=ERRORS)
async def patient_recommendations(patient_id: uuid.UUID, me: Me, db: DB) -> list[RecommendationOut]:
    """Suggestions, newest first, each with its review if it has one. Also requests no meal passed the checks for."""
    patient, permission = await _patient(db, me, patient_id, "recommendations")
    rows = await db.scalars(
        select(Recommendation)
        .where(Recommendation.user_id == patient.user_id, _shown())
        .order_by(Recommendation.created_at.desc())
        .limit(LISTED)
    )
    return [await _shared(db, r, permission.scopes) for r in rows.all()]


@router.get(
    "/patients/{patient_id}/recommendations/{recommendation_id}", response_model=RecommendationOut, responses=ERRORS
)
async def patient_recommendation(
    patient_id: uuid.UUID, recommendation_id: uuid.UUID, me: Me, db: DB
) -> RecommendationOut:
    patient, permission = await _patient(db, me, patient_id, "recommendations")
    rec = await db.scalar(
        select(Recommendation).where(
            Recommendation.recommendation_id == recommendation_id, Recommendation.user_id == patient.user_id,
            _shown(),
        )
    )  # fmt: skip
    if rec is None:
        raise not_shared()
    return await _shared(db, rec, permission.scopes)


@router.post(
    "/patients/{patient_id}/recommendations/{recommendation_id}/review",
    status_code=201, response_model=RecommendationOut, responses=ERRORS,
)  # fmt: skip
async def review(
    patient_id: uuid.UUID, recommendation_id: uuid.UUID, body: ReviewIn, me: Me, db: DB,
    key: str = Depends(require_idempotency_key),
) -> RecommendationOut:  # fmt: skip
    """Approve, revise or reject one suggestion, once, with a reason. Returns the original with the decision."""
    d = await my_dietitian(db, me)
    # Checked before a stored answer can be replayed: a retry after the sharing ended shows nothing either.
    await permission_for(db, d, patient_id, "recommendations")

    async def work() -> RecommendationOut:
        permission = await permission_for(db, d, patient_id, "recommendations", lock=True)
        rec = await db.scalar(
            select(Recommendation)
            .where(Recommendation.recommendation_id == recommendation_id, Recommendation.user_id == patient_id)
            .with_for_update()
        )
        meal = (await _results(db, [recommendation_id])).get(recommendation_id)
        if rec is None:
            raise not_shared()
        asked = (rec.model_config_used or {})["request"]
        if rec.status == "WITHHELD" and not asked.get("alternative_to"):
            if body.decision != "revise":
                text = "No meal was suggested, so there is nothing to approve or reject. You can propose a meal."
                raise ApiError(409, "no_meal", text, "decision")
            meal = {"meal_types": [asked["meal_type"]] if asked.get("meal_type") else []}
        elif rec.status not in ("RELEASED", "OUTDATED") or meal is None:
            raise not_shared()
        if (rec.model_config_used or {})["request"].get("revision_of"):
            raise ApiError(409, "already_reviewed", "This meal already comes from a dietitian's review.")
        existing = await db.scalar(
            select(ProfessionalReview.review_id).where(ProfessionalReview.recommendation_id == recommendation_id)
        )
        if existing is not None:
            raise ApiError(409, "already_reviewed", "This suggestion already has a review.")
        row = await decide(db, d, permission, rec, meal, body)
        audit(db, me.user_id, f"review:{row.decision}", f"recommendation:{recommendation_id}")
        return await _shared(db, rec, permission.scopes)

    return await run_once(
        db, user_id=me.user_id, endpoint=f"POST /dietitian/recommendations/{recommendation_id}/review", key=key,
        payload=body.model_dump(mode="json"), model=RecommendationOut, work=work,
    )  # fmt: skip
