"""ERD-1 recommendations, feedback, review and sharing groups."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, uuid_pk
from app.db.models.enums import (
    ADHERENCE,
    AGENT_ROLES,
    CHECK_RESULTS,
    RECOMMENDATION_STATUSES,
    REVIEW_DECISIONS,
    SAFETY_CHECK_TYPES,
    SHARING_STATUSES,
    one_of,
)


class Recommendation(Base):
    __tablename__ = "recommendation"
    __table_args__ = (one_of("status", RECOMMENDATION_STATUSES),)

    recommendation_id: Mapped[uuid_pk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.user_id", ondelete="CASCADE"), index=True)
    state_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("twin_state.state_id"))
    status: Mapped[str] = mapped_column(String(30), default="REQUESTED")
    explanation: Mapped[str | None] = mapped_column(Text)
    withhold_reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # MVP extensions (FR30, FR39, NFR11)
    request_id: Mapped[str | None] = mapped_column(String(128))
    outdated_reason: Mapped[str | None] = mapped_column(Text)
    model_config_used: Mapped[dict[str, Any] | None] = mapped_column("model_config", JSONB)


class RecommendedItem(Base):
    __tablename__ = "recommended_item"

    item_id: Mapped[uuid_pk]
    recommendation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="CASCADE"), index=True
    )
    catalogue_meal_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("catalogue_meal.catalogue_meal_id"))
    rank: Mapped[int] = mapped_column(Integer)


class AgentResult(Base):
    __tablename__ = "agent_result"
    __table_args__ = (one_of("role", AGENT_ROLES),)

    agent_result_id: Mapped[uuid_pk]
    recommendation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(40))
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # MVP extension (SI04)
    state_version: Mapped[int | None] = mapped_column(Integer)  # MVP extension (SI04)


class SafetyCheck(Base):
    __tablename__ = "safety_check"
    __table_args__ = (one_of("check_type", SAFETY_CHECK_TYPES), one_of("result", CHECK_RESULTS))

    check_id: Mapped[uuid_pk]
    recommendation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="CASCADE"), index=True
    )
    check_type: Mapped[str] = mapped_column(String(40))
    result: Mapped[str] = mapped_column(String(20))
    detail: Mapped[dict[str, Any] | None] = mapped_column(JSONB)  # MVP extension: rule and evidence
    rule_id: Mapped[str | None] = mapped_column(String(20))  # MVP extension


class RecommendationEvidence(Base):
    __tablename__ = "recommendation_evidence"

    rec_evidence_id: Mapped[uuid_pk]
    recommendation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="CASCADE"), index=True
    )
    evidence_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("evidence.evidence_id"))


class Feedback(Timestamps, Base):
    __tablename__ = "feedback"
    __table_args__ = (one_of("adherence_status", ADHERENCE),)

    feedback_id: Mapped[uuid_pk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.user_id", ondelete="CASCADE"), index=True)
    recommendation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("recommendation.recommendation_id"))
    adherence_status: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str | None] = mapped_column(Text)
    rating: Mapped[int | None] = mapped_column(Integer)
    comment: Mapped[str | None] = mapped_column(Text)
    event_time: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # INC-05: a changed answer keeps the old one; the meal logged with "I ate this"
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("feedback.feedback_id"))
    meal_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("meal.meal_id", ondelete="SET NULL"))


class Dietitian(Timestamps, Base):
    """The professional side of an account with role "dietitian" (INC-07)."""

    __tablename__ = "dietitian"

    dietitian_id: Mapped[uuid_pk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.user_id", ondelete="CASCADE"), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320), unique=True)
    license_number: Mapped[str | None] = mapped_column(String(100))  # not verified in the prototype (D43)


class SharingInvite(Base):
    """A one-time code the user hands to a dietitian. It works only for the email address it was made for."""

    __tablename__ = "sharing_invite"

    invite_id: Mapped[uuid_pk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.user_id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320))
    code: Mapped[str] = mapped_column(String(20), unique=True)
    scopes: Mapped[list[str]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SharingPermission(Timestamps, Base):
    """What one dietitian may read. Changing the choice ends this row and starts a new one, so the history stays."""

    __tablename__ = "sharing_permission"
    __table_args__ = (
        one_of("status", SHARING_STATUSES),
        Index(
            "uq_sharing_permission_active", "user_id", "dietitian_id", unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )  # fmt: skip

    permission_id: Mapped[uuid_pk]
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.user_id", ondelete="CASCADE"), index=True)
    dietitian_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("dietitian.dietitian_id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(20), default="active")
    scopes: Mapped[list[str]] = mapped_column(JSONB, server_default="[]")  # an old row shares nothing
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProfessionalReview(Base):
    """One decision per recommendation (FR37). The reviewer's name is copied here, so the decision stays readable after
    the sharing ends or the dietitian closes the account."""

    __tablename__ = "professional_review"
    __table_args__ = (one_of("decision", REVIEW_DECISIONS),)

    review_id: Mapped[uuid_pk]
    recommendation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="CASCADE"), unique=True
    )
    dietitian_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("dietitian.dietitian_id", ondelete="SET NULL"), index=True
    )
    permission_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sharing_permission.permission_id", ondelete="SET NULL")
    )
    reviewer_name: Mapped[str] = mapped_column(String(200), server_default="")
    reviewer_license: Mapped[str | None] = mapped_column(String(100))
    decision: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(Text)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # "revise" only: the new suggestion, which passed every check on its own
    revised_recommendation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("recommendation.recommendation_id", ondelete="SET NULL")
    )
