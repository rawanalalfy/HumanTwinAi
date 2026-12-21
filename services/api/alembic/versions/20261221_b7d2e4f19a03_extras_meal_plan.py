"""extras: meal plan (week plan and shopping list)

Revision ID: b7d2e4f19a03
Revises: 6fabefcb7af6
Create Date: 2026-12-21 17:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b7d2e4f19a03"
down_revision: str | None = "6fabefcb7af6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "meal_plan",
        sa.Column("plan_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("state_id", sa.UUID(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("request_id", sa.String(length=128), nullable=False),
        sa.Column("request", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("days", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("shopping", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("engine", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("fix", sa.String(length=30), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "status IN ('queued', 'done', 'needs_information', 'failed')", name=op.f("ck_meal_plan_status_allowed")
        ),
        sa.ForeignKeyConstraint(
            ["state_id"], ["twin_state.state_id"], name=op.f("fk_meal_plan_state_id_twin_state"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["user.user_id"], name=op.f("fk_meal_plan_user_id_user"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("plan_id", name=op.f("pk_meal_plan")),
        sa.UniqueConstraint("user_id", "request_id", name="uq_meal_plan_user_request"),
    )
    op.create_index(op.f("ix_meal_plan_user_id"), "meal_plan", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_meal_plan_user_id"), table_name="meal_plan")
    op.drop_table("meal_plan")
