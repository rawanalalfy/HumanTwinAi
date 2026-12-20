"""Sharing, the user's side (UC22, FR36): invite a dietitian, choose what is shared, change it, end it.

The user gives the dietitian's email address and hands over the code shown here; the app sends nothing. The code works
once, for seven days, and only for an account with that address.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import DB, Me
from app.common.errors import ApiError, ErrorBody
from app.common.idempotency import require_idempotency_key, run_once
from app.db.models import Dietitian, SharingInvite, SharingPermission, User
from app.db.models.enums import SHARING_SCOPES
from app.sharing.permissions import Scope, audit

router = APIRouter(prefix="/api/v1/sharing", tags=["sharing"])
ERRORS: dict[int | str, dict[str, Any]] = {c: {"model": ErrorBody} for c in (400, 401, 403, 404, 409, 422)}

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no I, L, O, 0 or 1: easy to read out
CODE_DAYS = 7
MAX_OPEN_INVITES = 10


class ScopesIn(BaseModel):
    scopes: list[Scope] = Field(min_length=1, max_length=5, description="Nothing outside this list can be read")

    @field_validator("scopes")
    @classmethod
    def _in_order(cls, value: list[Scope]) -> list[Scope]:
        return [s for s in SHARING_SCOPES if s in value]


class InviteIn(ScopesIn):
    email: EmailStr = Field(max_length=320, description="The dietitian's email address; nothing is sent to it")


class InviteOut(BaseModel):
    invite_id: uuid.UUID
    email: str
    code: str = Field(description="Give it to the dietitian yourself")
    scopes: list[Scope]
    expires_at: datetime


class PermissionOut(BaseModel):
    permission_id: uuid.UUID
    dietitian_name: str
    dietitian_email: str
    license_number: str | None = Field(description="As the dietitian typed it; nobody has verified it")
    scopes: list[Scope]
    active: bool
    granted_at: datetime
    revoked_at: datetime | None


class SharingOut(BaseModel):
    active: list[PermissionOut]
    ended: list[PermissionOut] = Field(description="Earlier sharing, newest first, kept as history")
    invites: list[InviteOut] = Field(description="Codes not used yet")


def _invite_out(i: SharingInvite) -> InviteOut:
    return InviteOut(
        invite_id=i.invite_id, email=i.email, code=i.code, scopes=i.scopes, expires_at=i.expires_at
    )  # fmt: skip


def _permission_out(p: SharingPermission, d: Dietitian) -> PermissionOut:
    return PermissionOut(
        permission_id=p.permission_id, dietitian_name=d.name, dietitian_email=d.email,
        license_number=d.license_number, scopes=p.scopes, active=p.status == "active", granted_at=p.granted_at,
        revoked_at=p.revoked_at,
    )  # fmt: skip


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def _open(user_id: uuid.UUID) -> Any:
    return select(SharingInvite).where(
        SharingInvite.user_id == user_id, SharingInvite.accepted_at.is_(None), SharingInvite.cancelled_at.is_(None),
        SharingInvite.expires_at > datetime.now(UTC),
    )  # fmt: skip


@router.get("", response_model=SharingOut, responses=ERRORS)
async def overview(me: Me, db: DB) -> SharingOut:
    rows = (
        await db.execute(
            select(SharingPermission, Dietitian)
            .join(Dietitian, Dietitian.dietitian_id == SharingPermission.dietitian_id)
            .where(SharingPermission.user_id == me.user_id)
            .order_by(SharingPermission.granted_at.desc())
        )
    ).all()
    shown = [_permission_out(p, d) for p, d in rows]
    invites = await db.scalars(_open(me.user_id).order_by(SharingInvite.created_at.desc()))
    return SharingOut(
        active=[p for p in shown if p.active], ended=[p for p in shown if not p.active],
        invites=[_invite_out(i) for i in invites],
    )  # fmt: skip


@router.post("/invites", status_code=201, response_model=InviteOut, responses=ERRORS)
async def invite(body: InviteIn, me: Me, db: DB, key: str = Depends(require_idempotency_key)) -> InviteOut:
    """Make a code for one dietitian. Nothing is shared until the dietitian enters it. A newer code for the same
    address replaces the older one."""

    async def work() -> InviteOut:
        user = await db.scalar(select(User).where(User.user_id == me.user_id).with_for_update())
        email = body.email.strip().lower()
        if user is not None and user.email == email:
            raise ApiError(422, "validation_error", "This is your own address. Enter the dietitian's.", "email")
        waiting = (await db.scalars(_open(me.user_id))).all()
        for old in waiting:
            if old.email == email:
                old.cancelled_at = datetime.now(UTC)
        if sum(1 for i in waiting if i.email != email) >= MAX_OPEN_INVITES:
            raise ApiError(409, "too_many_invites", "Cancel a code you no longer need first.")
        row = SharingInvite(
            invite_id=uuid.uuid4(), user_id=me.user_id, email=email, code=new_code(), scopes=list(body.scopes),
            expires_at=datetime.now(UTC) + timedelta(days=CODE_DAYS),
        )  # fmt: skip
        db.add(row)
        audit(db, me.user_id, "sharing_invite", f"invite:{row.invite_id}")
        return _invite_out(row)

    return await run_once(
        db, user_id=me.user_id, endpoint="POST /sharing/invites", key=key, payload=body.model_dump(mode="json"),
        model=InviteOut, work=work,
    )  # fmt: skip


@router.delete("/invites/{invite_id}", response_model=SharingOut, responses=ERRORS)
async def cancel_invite(invite_id: uuid.UUID, me: Me, db: DB) -> SharingOut:
    row = await db.scalar(
        select(SharingInvite)
        .where(SharingInvite.invite_id == invite_id, SharingInvite.user_id == me.user_id)
        .with_for_update()
    )
    if row is None:
        raise ApiError(404, "not_found", "This code does not exist.")
    if row.accepted_at is not None:
        raise ApiError(409, "already_used", "The dietitian already used this code. End the sharing instead.")
    row.cancelled_at = row.cancelled_at or datetime.now(UTC)
    await db.commit()
    return await overview(me, db)


async def _mine(db: AsyncSession, user_id: uuid.UUID, permission_id: uuid.UUID) -> SharingPermission:
    row: SharingPermission | None = await db.scalar(
        select(SharingPermission)
        .where(SharingPermission.permission_id == permission_id, SharingPermission.user_id == user_id)
        .with_for_update()
    )
    if row is None:
        raise ApiError(404, "not_found", "This sharing does not exist.")
    return row


def end(row: SharingPermission) -> None:
    row.status, row.revoked_at = "revoked", datetime.now(UTC)


@router.put("/{permission_id}", response_model=SharingOut, responses=ERRORS)
async def change(permission_id: uuid.UUID, body: ScopesIn, me: Me, db: DB) -> SharingOut:
    """Share more or less with the same dietitian. The earlier choice stays in the history."""
    row = await _mine(db, me.user_id, permission_id)
    if row.status != "active":
        raise ApiError(409, "sharing_ended", "This sharing has ended. Make a new code to share again.")
    if list(row.scopes) != list(body.scopes):
        end(row)
        await db.flush()
        db.add(
            SharingPermission(
                permission_id=uuid.uuid4(), user_id=me.user_id, dietitian_id=row.dietitian_id, status="active",
                scopes=list(body.scopes), granted_at=datetime.now(UTC),
            )
        )  # fmt: skip
        audit(db, me.user_id, "sharing_changed", f"permission:{permission_id}")
    await db.commit()
    return await overview(me, db)


@router.post("/{permission_id}/revoke", response_model=SharingOut, responses=ERRORS)
async def revoke(permission_id: uuid.UUID, me: Me, db: DB) -> SharingOut:
    """End the sharing. The dietitian's next request is refused. Doing it twice changes nothing."""
    row = await _mine(db, me.user_id, permission_id)
    if row.status == "active":
        end(row)
        audit(db, me.user_id, "sharing_revoked", f"permission:{permission_id}")
    await db.commit()
    return await overview(me, db)
