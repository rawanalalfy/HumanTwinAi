"""NFR09: delete an account and everything kept about it, as the privacy notice says.

Order: the photos in object storage first, then every database row in one transaction. If storage fails, nothing in the
database is touched and the person can try again; a photo is never left behind without its owner's record.
Dietitian access ends at once, because the sharing rows and every session are gone in the same transaction.
"""

import asyncio
import uuid
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select

from app.auth import ratelimit
from app.auth.deps import DB, Me
from app.auth.security import verify_password
from app.common.errors import ApiError, ErrorBody
from app.db.models import AuditEvent, Meal, SharingPermission, User
from app.db.models.system import IdempotencyKey, Job
from app.media.storage import StorageService

router = APIRouter(prefix="/api/v1/account", tags=["account"])
ERRORS: dict[int | str, dict[str, Any]] = {
    400: {"model": ErrorBody}, 401: {"model": ErrorBody}, 429: {"model": ErrorBody}, 503: {"model": ErrorBody},
}  # fmt: skip
POLICY_VERSION = "2026-12-20"
LIMITED = [Depends(ratelimit.limit_auth_requests)]


class DeleteIn(BaseModel):
    password: str = Field(min_length=1, max_length=200, description="The account's password, asked again")
    confirm: str = Field(description='Must be the word "DELETE"')


class DeletedOut(BaseModel):
    deleted: bool = True
    photos_deleted: int
    dietitian_access_ended: int
    policy_version: str = POLICY_VERSION


@router.post("/delete", response_model=DeletedOut, responses=ERRORS, dependencies=LIMITED)
async def delete_account(body: DeleteIn, me: Me, db: DB) -> DeletedOut:
    if body.confirm.strip() != "DELETE":
        raise ApiError(400, "confirm_required", "Type DELETE to confirm.", "confirm")
    user = await db.get(User, me.user_id)
    assert user is not None
    await ratelimit.check_login_failures(user.email)
    if not verify_password(user.password_hash, body.password):
        await ratelimit.record_login_failure(user.email)
        raise ApiError(401, "invalid_credentials", "The password is not correct.", "password")

    keys = list(
        dict.fromkeys(
            k for k in (await db.scalars(select(Meal.photo_key).where(Meal.user_id == user.user_id))).all() if k
        )
    )
    storage = StorageService()
    try:
        for key in keys:
            await asyncio.to_thread(storage.delete, key)
    except Exception:
        raise ApiError(
            503, "storage_unavailable", "Your photos could not be deleted just now, so nothing was deleted. Try again."
        ) from None

    shared = await db.scalar(
        select(func.count())
        .select_from(SharingPermission)
        .where(SharingPermission.user_id == user.user_id, SharingPermission.status == "active")
    )
    uid = user.user_id
    await db.execute(delete(IdempotencyKey).where(IdempotencyKey.user_id == uid))  # saved replies hold personal data
    await db.execute(delete(Job).where(Job.user_id == uid))
    await db.execute(delete(AuditEvent).where(or_(AuditEvent.actor == str(uid), AuditEvent.target == f"user:{uid}")))
    await db.execute(delete(User).where(User.user_id == uid))  # every other table goes with it (ON DELETE CASCADE)
    db.add(AuditEvent(actor=str(uuid.uuid5(uuid.NAMESPACE_URL, f"deleted:{uid}")), action="account_deleted",
                      target="account"))  # fmt: skip
    await db.commit()
    await ratelimit.clear_login_failures(user.email)
    return DeletedOut(photos_deleted=len(keys), dietitian_access_ended=int(shared or 0))
