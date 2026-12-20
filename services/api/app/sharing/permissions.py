"""Who may read what (FR36, NFR07). Every dietitian request asks the database again, so ending the sharing works on the
very next request; nothing about a permission is cached or put in a token."""

import uuid
from typing import Literal, get_args

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser
from app.common.errors import ApiError
from app.db.models import AuditEvent, Dietitian, SharingPermission
from app.db.models.enums import SHARING_SCOPES

Scope = Literal["profile", "meals", "daily_records", "medications", "recommendations"]
assert get_args(Scope) == SHARING_SCOPES


def not_shared() -> ApiError:
    return ApiError(404, "not_shared", "This person does not share this with you.")


async def my_dietitian(db: AsyncSession, me: CurrentUser) -> Dietitian:
    row: Dietitian | None = await db.scalar(select(Dietitian).where(Dietitian.user_id == me.user_id))
    if row is None:
        raise ApiError(403, "forbidden", "This account cannot use this feature.")
    return row


async def permission_for(
    db: AsyncSession, dietitian: Dietitian, user_id: uuid.UUID, scope: Scope | None, *, lock: bool = False
) -> SharingPermission:
    """The active permission, or 404. The answer is the same for an unknown person, an ended sharing and a part that is
    not shared, so it gives nothing away. `lock` makes a review and an ending wait for each other."""
    query = select(SharingPermission).where(
        SharingPermission.user_id == user_id,
        SharingPermission.dietitian_id == dietitian.dietitian_id,
        SharingPermission.status == "active",
    )
    row: SharingPermission | None = await db.scalar(
        query.with_for_update().execution_options(populate_existing=True) if lock else query
    )
    if row is None or (scope is not None and scope not in row.scopes):
        raise not_shared()
    return row


def audit(db: AsyncSession, actor: uuid.UUID, action: str, target: str) -> None:
    db.add(AuditEvent(actor=str(actor), action=action, target=target))
