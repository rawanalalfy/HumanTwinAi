"""Quick add: understand a short sentence. Nothing is saved here and the text is neither stored nor logged."""

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import AwareDatetime, BaseModel, Field, TypeAdapter, ValidationError

from app.assistant.chat import ChatOut, reply
from app.assistant.menu import MenuCheckOut, check_menu
from app.assistant.quick_add import language_of
from app.assistant.understand import understand
from app.assistant.urgent import urgent
from app.auth import ratelimit
from app.auth.deps import DB, Me
from app.common.errors import ApiError, ErrorBody
from app.records.daily import RecordIn

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])
ERRORS: dict[int | str, dict[str, Any]] = {401: {"model": ErrorBody}, 422: {"model": ErrorBody}}
_RECORDS: TypeAdapter[list[RecordIn]] = TypeAdapter(list[RecordIn])


class QuickAddIn(BaseModel):
    text: str = Field(min_length=1, max_length=300, examples=["I slept 6 hours", "مشيت ٣٠ دقيقة"])
    local_time: AwareDatetime = Field(description="The phone's clock with its UTC offset")


class QuickAddOut(BaseModel):
    language: Literal["en", "ar"]
    records: list[RecordIn] = Field(description="A proposal. Send it to POST /daily-records once the user agrees")
    hint: Literal["meal", "allergy", "medicine"] | None = Field(description="The screen this belongs to instead")
    read_by: Literal["rules", "model"] = Field(description="Whether a language model read the sentence")
    message: str | None = Field(description="Why nothing is proposed, in the language of the sentence")


@router.post("/quick-add", response_model=QuickAddOut, responses=ERRORS)
async def quick_add(body: QuickAddIn, me: Me) -> QuickAddOut:
    """Understand a sentence: fixed rules, then the language model if one is set up. Saves nothing.

    The model gets only the sentence. Every number it returns must be in the sentence, or nothing is proposed.
    """
    if abs(body.local_time - datetime.now(UTC)) > timedelta(days=1):
        raise ApiError(422, "validation_error", "The device clock differs too much from the server.", "local_time")
    await ratelimit.limit_quick_add(me.user_id)
    if (warning := urgent(body.text)) is not None:
        return QuickAddOut(
            language=language_of(body.text), records=[], hint=None, read_by="rules", message=warning
        )  # fmt: skip
    found = await understand(body.text, body.local_time)
    try:
        records = _RECORDS.validate_python(found.records)
    except ValidationError as exc:
        reason = str(exc.errors()[0]["msg"]).removeprefix("Value error, ")
        return QuickAddOut(language=found.language, records=[], hint=None, read_by=found.read_by, message=reason)
    return QuickAddOut(
        language=found.language, records=records, hint=found.hint, read_by=found.read_by, message=found.reason
    )


@router.post("/chat", response_model=ChatOut, responses=ERRORS)
async def chat(body: QuickAddIn, me: Me, db: DB) -> ChatOut:
    """Answer one message. Saves nothing: it returns a proposal, a check result or the screen to open, and the app
    saves through the ordinary endpoints once the user agrees. The message is neither stored nor logged."""
    if abs(body.local_time - datetime.now(UTC)) > timedelta(days=1):
        raise ApiError(422, "validation_error", "The device clock differs too much from the server.", "local_time")
    await ratelimit.limit_quick_add(me.user_id)
    return await reply(db, me.user_id, body.text, body.local_time)


class MenuIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000, description="One dish per line; prices are ignored")
    local_time: AwareDatetime


@router.post("/menu-check", response_model=MenuCheckOut, responses=ERRORS | {409: {"model": ErrorBody}})
async def menu_check(body: MenuIn, me: Me, db: DB) -> MenuCheckOut:
    """Check each dish of a menu against the twin. Nothing is created or saved."""
    return await check_menu(db, me.user_id, body.text, body.local_time)
