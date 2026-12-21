"""Menu check (extra feature after INC-08): paste or type a restaurant menu, see each dish against your twin.

A restaurant's recipe is never known, so nothing on a menu is cleared:
- A dish that names a recorded allergy, whose usual recipe (the app's catalogue) contains one, that the graph links to
  a recorded medicine, or that breaks a dietary rule is shown as a conflict (FAILED).
- Everything else is "ask the staff" for the allergies (UNRESOLVED, rule 6: an unconfirmed ingredient never clears an
  allergy check), with the same medicine checks a food question gets.
- Portions are unknown, so no nutrition limit is applied to a dish; a pregnancy or condition note still shows.
Every result names the twin version it used. Nothing is logged or saved.
"""

import asyncio
import re
from dataclasses import replace
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.assistant.chat import Subject, _graph_food, _named_allergy, _one_food, check_subject
from app.assistant.foods import FoodIndex
from app.common.errors import ApiError
from app.kg.bridge import get_kg
from app.recommend.interfaces import Context
from app.recommend.roles import CataloguePlanner, PreferenceRules, RuleSafetyChecker
from app.recommend.router import CheckOut, check_out
from app.recommend.service import load_context
from app.safety.checks import OK, Check
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin, latest_state

MAX_LINES = 30
_PRICE = re.compile(
    r"(?:[\$€£]\s*)?\d+(?:[.,]\d+)?\s*(?:egp|le|l\.e\.?|usd|eur|sar|aed|\$|€|£|جنيه|ج\.م|ريال|درهم)?\s*$", re.I
)
_BULLET = re.compile(r"^\s*(?:[-*•·]|\d+[.)])\s*")

Outcome = Literal["conflict", "ask", "no_conflict_found", "not_recognised"]


class MenuLineOut(BaseModel):
    text: str = Field(description="The line as read, without its price")
    matched: list[str] = Field(description="Dishes and foods recognised in the line")
    from_catalogue: bool = Field(description="A dish matched a catalogue meal; its usual recipe was checked")
    outcome: Outcome
    checks: list[CheckOut]
    not_recognised: list[str]


class MenuCheckOut(BaseModel):
    twin_version: int
    lines: list[MenuLineOut]
    note: str


def lines_of(text: str) -> list[str]:
    out = []
    for raw in text.splitlines():
        line = _PRICE.sub("", _BULLET.sub("", raw)).strip(" .:-–—|\t")
        if len(re.sub(r"\W", "", line)) >= 2:
            out.append(line[:200])
    return out


def check_dish(checker: RuleSafetyChecker, rules: PreferenceRules, s: Subject, ctx: Context) -> list[Check]:
    """The checks of a food question, with nothing cleared: the restaurant's recipe and portion are not known."""
    out = check_subject(checker, rules, replace(s, in_catalogue=False, is_meal=False), ctx)
    if s.in_catalogue and s.is_meal:
        broken = next(
            (x.reason for x in rules.exclude([s.candidate], ctx)[1] if x.outcome in ("RULE_EXCLUDED", "REJECTED")), None
        )
        if broken:
            out = [c for c in out if c.check_type != "foods_known"]
            out.insert(0, Check("foods_known", "FAILED", f"In its usual recipe: {broken}"))
    return out


WORST = ("FAILED", "ERROR", "UNRESOLVED", "PASSED", "NOT_APPLICABLE")


def merge(results: list[Check]) -> list[Check]:
    """One check of each kind for the whole dish: its worst result, with the reasons that gave that result."""
    out = []
    for kind in dict.fromkeys(c.check_type for c in results):
        same = [c for c in results if c.check_type == kind]
        worst = min(same, key=lambda c: WORST.index(c.result))
        texts = dict.fromkeys(c.text for c in same if c.result == worst.result)
        out.append(replace(worst, text=" ".join(texts), trace=[t for c in same for t in c.trace]))
    return sorted(out, key=lambda c: WORST.index(c.result))


def outcome(checks: list[Check], matched: bool) -> Outcome:
    results = {c.result for c in checks}
    if "FAILED" in results:
        return "conflict"
    if not matched:
        return "not_recognised"
    return "no_conflict_found" if results <= set(OK) else "ask"


async def check_menu(db: AsyncSession, user_id: object, text: str, at: datetime) -> MenuCheckOut:
    lines = lines_of(text)
    if not lines:
        raise ApiError(422, "validation_error", "Type or paste at least one dish, one per line.", "text")
    if len(lines) > MAX_LINES:
        raise ApiError(422, "validation_error", f"Check at most {MAX_LINES} dishes at a time.", "text")
    state = await latest_state(db, (await get_twin(db, user_id)).twin_id)  # type: ignore[arg-type]
    if state is None:
        raise ApiError(
            409, "profile_needed", "Fill in your profile first, so there is something to check dishes against."
        )
    ctx = await load_context(db, user_id, {"local_date": at.date().isoformat()})  # type: ignore[arg-type]
    catalogue = await CataloguePlanner().candidates(db)
    index, kg, dri = FoodIndex(catalogue), get_kg(), get_dri()
    checker, rules = RuleSafetyChecker(KnowledgeEvidence(kg), dri), PreferenceRules(dri)
    out = MenuCheckOut(
        twin_version=ctx.version, lines=[],
        note="A restaurant's recipe and portions are not known, so no dish is cleared for your allergies: ask the "
        "staff. A match with a catalogue meal checks its usual recipe, which may differ from the restaurant's.",
    )  # fmt: skip
    for line in lines:
        scan = index.scan(line)
        subjects: list[Subject] = []
        results: list[Check] = []
        named: list[str] = []
        left: list[str] = []
        for f in scan.found:
            if f.meal is not None:
                subjects.append(Subject(f.meal.name, f.meal, True, True))
            else:
                subjects += [Subject(f.said, await _one_food(db, i), True, False) for i in f.items[:1]]
        for phrase in scan.left:
            hit = _named_allergy(phrase, ctx)
            found = await asyncio.to_thread(_graph_food, kg, phrase) if kg.ok else None
            if hit is not None:
                results.append(hit)
                named.append(phrase)
            elif found is not None:
                subjects.append(found)
            else:
                left.append(phrase)
        for s in subjects:
            results += await asyncio.to_thread(check_dish, checker, rules, s, ctx)
        shown = merge(results)
        out.lines.append(
            MenuLineOut(
                text=line, matched=list(dict.fromkeys([*(s.name for s in subjects), *named])),
                from_catalogue=any(s.is_meal for s in subjects), outcome=outcome(shown, bool(subjects or named)),
                checks=[check_out(c.as_dict() | {"trace": len(c.trace)}) for c in shown], not_recognised=left,
            )
        )  # fmt: skip
    return out
