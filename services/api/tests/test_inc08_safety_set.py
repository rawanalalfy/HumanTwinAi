"""INC-08 safety test set (SRS "safety test set"): one documented case per rule and per status, with the rule that
applies and the expected outcome. Every case runs the real rules on the real knowledge graph (no database, no model).

    WRITE_EVAL=1 uv run pytest tests/test_inc08_safety_set.py   # also writes docs/evaluation/safety_test_set.md
"""

import os
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app.kg.bridge import get_kg
from app.recommend.roles import RuleSafetyChecker
from app.recommend.service import ENGINE_VERSION
from app.safety import checks
from app.safety.checks import Check, Ingredient, verdict
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.safety.signature import version_check
from tests.test_inc04_unit import (
    DAY,
    GARLIC,
    PEANUT,
    PER_100G,
    RICE,
    context,
    eaten,
    meal,
    med,
    set_id,
    twin,
)

SAFE_WORD = re.compile(r"\b(un)?safe\b", re.I)
REPORT = Path(__file__).resolve().parents[3] / "docs" / "evaluation" / "safety_test_set.md"
SPINACH = [("Spinach, cooked", "spinach", ())]
NEED = 511.83 - 7.01 * 30 + 9.07 * 165 + 12.56 * 62  # highest estimated energy need of the test woman (DRI 2023)


@dataclass(frozen=True)
class Case:
    id: str
    check: str  # foods_known | allergies | medicines | clinical_limits | twin_version | verdict
    rule: str | None
    given: str
    expected: str  # result, or the lifecycle status for verdict cases
    run: Callable[[KnowledgeEvidence], Check | str]


def full(m: Any, snapshot: dict[str, Any], evidence: KnowledgeEvidence, **kw: Any) -> list[Check]:
    return RuleSafetyChecker(evidence, get_dri()).check(m, context(snapshot, **kw)).checks


def one(kind: str, m: Any, snapshot: dict[str, Any], **kw: Any) -> Callable[[KnowledgeEvidence], Check]:
    return lambda ev: next(c for c in full(m, snapshot, ev, **kw) if c.check_type == kind)


def allergy(items: list[Ingredient], snapshot: dict[str, Any]) -> Callable[[KnowledgeEvidence], Check]:
    def go(ev: KnowledgeEvidence) -> Check:
        body, owner = checks.payload(items, snapshot, [])
        return checks.allergies(items, owner, snapshot, *ev.ask(body))

    return go


def limits(snapshot: dict[str, Any], today: Any = None, per: Any = None) -> Callable[[KnowledgeEvidence], Check]:
    m = meal("m", [("x", "x", ())], per=per)
    return lambda _ev: checks.clinical_limits(snapshot, m.totals, today, DAY, get_dri())


def status(m: Any, snapshot: dict[str, Any], **kw: Any) -> Callable[[KnowledgeEvidence], str]:
    return lambda ev: verdict(full(m, snapshot, ev, **kw))


def broken(ev: KnowledgeEvidence) -> KnowledgeEvidence:
    class Down(KnowledgeEvidence):
        def ask(self, body: Any) -> Any:
            return None, "The knowledge graph did not answer (test: graph switched off)."

    return Down(ev.kg)


def drug(name: str, **more: Any) -> dict[str, Any]:
    return med(name, product=set_id(name), **more)


NO_SODIUM = {k: v for k, v in PER_100G.items() if k != "sodium"}
UNKNOWN_FOOD = meal("u", [("House sauce", "zz-not-a-graph-food", ())])
NOT_IN_FDC = meal("n", [("Grandma's stew", "lentil", ())])


def _not_in_fdc(ev: KnowledgeEvidence) -> Check:
    items = [Ingredient("Grandma's stew", None, has_fdc=False)]
    body, _ = checks.payload(items, twin([]), [])
    return checks.foods_known(items, *ev.ask(body))


CASES: list[Case] = [
    # ---- check 1: foods known
    Case("F1", "foods_known", None, "White rice, a catalogue food with a FoodData Central record", "PASSED",
         one("foods_known", RICE, twin([]))),
    Case("F2", "foods_known", None, "A food with no FoodData Central record", "UNRESOLVED", _not_in_fdc),
    Case("F3", "foods_known", None, "An ingredient name that matches no food in the graph", "UNRESOLVED",
         one("foods_known", UNKNOWN_FOOD, twin([]))),
    Case("F4", "foods_known", None, "The knowledge graph does not answer", "ERROR",
         lambda ev: checks.foods_known([Ingredient("White rice", "white rice")], None, "graph down")),
    # ---- check 2: allergies
    Case("A1", "allergies", "R1", "Peanut dressing, person allergic to peanuts", "FAILED",
         one("allergies", PEANUT, twin(["Peanuts"]))),
    Case("A2", "allergies", None, "Allergy field left blank (unknown, not none)", "UNRESOLVED",
         one("allergies", RICE, twin(None))),
    Case("A3", "allergies", "R10", "Kiwi allergy, outside the 9 allergen groups the graph covers", "UNRESOLVED",
         one("allergies", RICE, twin(["kiwi"]))),
    Case("A4", "allergies", "R9", "Peanut only predicted from a photo, person allergic to peanuts", "UNRESOLVED",
         allergy([Ingredient("peanut", "peanut", status="predicted")], twin(["peanut"]))),
    Case("A5", "allergies", "R2", "An unknown sauce, person allergic to milk", "UNRESOLVED",
         allergy([Ingredient("house sauce", None)], twin(["milk"]))),
    Case("A6", "allergies", None, 'Person said "no allergies" explicitly', "NOT_APPLICABLE",
         one("allergies", RICE, twin([]))),
    Case("A7", "allergies", None, "White rice, person allergic to peanuts", "PASSED",
         one("allergies", RICE, twin(["peanut"]))),
    Case("A8", "allergies", None, "The knowledge graph does not answer", "ERROR",
         lambda ev: checks.allergies([], [], twin(["milk"]), None, "graph down")),
    # ---- check 3: medicines
    Case("M1", "medicines", None, "No medicine recorded", "NOT_APPLICABLE", one("medicines", RICE, twin([]))),
    Case("M2", "medicines", None, "A medicine that ended before today", "NOT_APPLICABLE",
         one("medicines", RICE, twin([], [med("metformin", end_date="2026-12-01")]))),
    Case("M3", "medicines", None, "11 medicines, more than the graph accepts", "UNRESOLVED",
         one("medicines", RICE, twin([], [med(f"m{i}") for i in range(11)]))),
    Case("M4", "medicines", "R8", '"not a medicine" typed as a medicine', "UNRESOLVED",
         one("medicines", RICE, twin([], [med("not a medicine")]))),
    Case("M5", "medicines", "R6", "Metformin without the exact product chosen", "UNRESOLVED",
         one("medicines", RICE, twin([], [med("metformin")]))),
    Case("M6", "medicines", "R11", "Metformin with a warfarin product label", "UNRESOLVED",
         lambda ev: one("medicines", RICE, twin([], [med("metformin", product=set_id("warfarin"))]))(ev)),
    Case("M7", "medicines", "R3", "Garlic with warfarin: human studies exist for the pair", "UNRESOLVED",
         lambda ev: one("medicines", GARLIC, twin([], [drug("warfarin")]))(ev)),
    Case("M8", "medicines", "R3", "Studies that report different effects (R4: no effect is picked)", "UNRESOLVED",
         lambda _ev: checks.medicines([med("x")], {"meal_timing": [], "food_drug": {"checks": [{
             "status": "HUMAN_STUDY_EVIDENCE_FOUND", "matched_records": 2, "food": {"input": "food"},
             "drug": {"input": "x", "status": "RESOLVED"},
             "records": [{"source_effect": e, "pmid": e, "title": "t", "publication_url": None}
                         for e in ("Harmful", "No effect")]}]}}, None)),
    Case("M9", "medicines", "R12", "Ciprofloxacin eye drops (not taken by mouth)", "NOT_APPLICABLE",
         one("medicines", RICE, twin([], [med("ciprofloxacin", "ophthalmic")]))),
    Case("M10", "medicines", "R5", "White rice with metformin, exact product chosen, no study found", "PASSED",
         lambda ev: one("medicines", RICE, twin([], [drug("metformin")]))(ev)),
    Case("M11", "medicines", "VK1", "Spinach (400 µg vitamin K) with warfarin", "UNRESOLVED",
         lambda ev: one("medicines", meal("g", SPINACH, vitamin_k=400), twin([], [drug("warfarin")]))(ev)),
    Case("M12", "medicines", "VK1", "Spinach with warfarin, vitamin K amount unknown", "UNRESOLVED",
         lambda ev: one("medicines", meal("g", SPINACH, vitamin_k=None), twin([], [drug("warfarin")]))(ev)),
    Case("M13", "medicines", "R5", "Spinach with 23.9 µg vitamin K (below the label level) with warfarin", "PASSED",
         lambda ev: one("medicines", meal("g", SPINACH, vitamin_k=23.9), twin([], [drug("warfarin")]))(ev)),
    Case("M14", "medicines", None, "The knowledge graph does not answer", "ERROR",
         lambda _ev: checks.medicines([med("metformin")], None, "graph down")),
    # ---- check 4: clinical limits (Dietary Reference Intakes)
    Case("L1", "clinical_limits", None, "Recorded condition (hypertension) with no sourced limit", "UNRESOLVED",
         limits(twin([], conditions=["hypertension"]))),
    Case("L2", "clinical_limits", None, "Pregnancy recorded", "UNRESOLVED", limits(twin([], pregnancy="pregnant"))),
    Case("L3", "clinical_limits", None, "Date of birth missing", "UNRESOLVED", limits(twin([], date_of_birth=None))),
    Case("L4", "clinical_limits", None, "A child of 10 (no sodium level on file for the age)", "UNRESOLVED",
         limits(twin([], date_of_birth="2016-01-01"))),
    Case("L5", "clinical_limits", None, "2,101 mg sodium already logged + 200 mg meal (CDRR 2,300 mg)", "FAILED",
         limits(twin([]), eaten(sodium=2101))),
    Case("L6", "clinical_limits", None, "2,100 mg logged + 200 mg meal = 2,300 mg, the level itself", "PASSED",
         limits(twin([]), eaten(sodium=2100))),
    Case("L7", "clinical_limits", None, "The meal's sodium is unknown (not zero)", "UNRESOLVED",
         limits(twin([]), per=NO_SODIUM)),
    Case("L8", "clinical_limits", None, "A food logged today has no sodium value", "UNRESOLVED",
         limits(twin([]), eaten(sodium=None))),
    Case("L9", "clinical_limits", None, "Weight-loss goal, weight missing", "UNRESOLVED",
         limits(twin([], goals=["weight_loss"], weight_kg=None))),
    Case("L10", "clinical_limits", None, "Weight-loss goal, the day would pass the highest energy need", "FAILED",
         limits(twin([], goals=["weight_loss"]), eaten(energy_kcal=NEED - 100))),
    Case("L11", "clinical_limits", None, "Weight-gain goal, the same day", "PASSED",
         limits(twin([], goals=["weight_gain"]), eaten(energy_kcal=NEED - 100))),
    # ---- twin version (Outdated)
    Case("T1", "twin_version", None, "Built on version 3, current version 3", "PASSED",
         lambda _ev: version_check(3, 3)),
    Case("T2", "twin_version", None, "Built on version 3, the twin changed to 4 during the check", "UNRESOLVED",
         lambda _ev: version_check(3, 4)),
    # ---- the lifecycle status that follows from the checks
    Case("V1", "verdict", None, "Rice, no allergies, no medicines, adult", "RELEASED", status(RICE, twin([]))),
    Case("V2", "verdict", "R1", "Peanut dressing, peanut allergy", "WITHHELD", status(PEANUT, twin(["peanut"]))),
    Case("V3", "verdict", None, "Only the person's own record is missing (blank allergies)", "NEEDS_INFORMATION",
         status(RICE, twin(None))),
    Case("V4", "verdict", "R3", "Garlic with warfarin (left for a professional)", "WITHHELD",
         lambda ev: status(GARLIC, twin([], [drug("warfarin")]))(ev)),
    Case("V5", "verdict", None, "The knowledge graph is down", "INCOMPLETE",
         lambda ev: verdict(full(RICE, twin(["milk"]), broken(ev)))),
]  # fmt: skip

RESULTS: dict[str, tuple[str, str | None, str]] = {}


@pytest.fixture(scope="module")
def evidence() -> KnowledgeEvidence:
    kg = get_kg()
    assert kg.ok, kg.error
    return KnowledgeEvidence(kg)


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.id)
def test_case(case: Case, evidence: KnowledgeEvidence) -> None:
    got = case.run(evidence)
    if isinstance(got, Check):
        outcome, rule, text = got.result, got.rule, got.text
        assert not SAFE_WORD.search(" ".join([got.text, *got.notes])), got.text
    else:
        outcome, rule, text = got, case.rule, ""
    RESULTS[case.id] = (outcome, rule, text)
    assert outcome == case.expected, text
    if case.check != "verdict":
        assert rule == case.rule, f"rule {rule} != {case.rule}: {text}"


def test_every_rule_and_status_has_a_case() -> None:
    rules = {c.rule for c in CASES}
    assert {"R1", "R2", "R3", "R5", "R6", "R8", "R9", "R10", "R11", "R12", "VK1"} <= rules
    for kind in ("foods_known", "allergies", "medicines", "clinical_limits"):
        got = {c.expected for c in CASES if c.check == kind}
        assert got >= {"PASSED", "UNRESOLVED"}, kind
    assert {c.expected for c in CASES} >= {"PASSED", "FAILED", "UNRESOLVED", "NOT_APPLICABLE", "ERROR"}
    assert {c.expected for c in CASES if c.check == "verdict"} == {
        "RELEASED", "WITHHELD", "NEEDS_INFORMATION", "INCOMPLETE",
    }  # fmt: skip


@pytest.mark.skipif(not os.environ.get("WRITE_EVAL"), reason="set WRITE_EVAL=1 to write the report")
def test_write_report() -> None:
    assert len(RESULTS) == len(CASES), "run the whole file so every case has a result"
    passed = sum(RESULTS[c.id][0] == c.expected for c in CASES)
    rows = "\n".join(
        f"| {c.id} | {c.check} | {c.rule or '-'} | {c.given} | {c.expected} | {RESULTS[c.id][0]} | "
        f"{'pass' if RESULTS[c.id][0] == c.expected else '**FAIL**'} |"
        for c in CASES
    )
    by_check = "\n".join(
        f"| {k} | {sum(1 for c in CASES if c.check == k)} | "
        f"{sum(1 for c in CASES if c.check == k and RESULTS[c.id][0] == c.expected)} |"
        for k in dict.fromkeys(c.check for c in CASES)
    )
    kg = get_kg()
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(f"""# Safety test set

Written {datetime.now(UTC).date().isoformat()} by `services/api/tests/test_inc08_safety_set.py` (run with
`WRITE_EVAL=1`). Knowledge graph built `{kg.manifest.get("created_on")}`; safety engine `{ENGINE_VERSION}`.

**Result: {passed} of {len(CASES)} cases give the expected outcome.** Each case runs the fixed rules on the real
knowledge graph; no language model is involved. Every check text is also searched for the word "safe" (none found).

## By check

| Check | Cases | Expected outcome |
|---|---|---|
{by_check}

## Cases

| ID | Check | Rule | Given | Expected | Got | |
|---|---|---|---|---|---|---|
{rows}

## Notes and limitations

- R4 (studies that disagree) is reported under R3 with the text "none is picked" (case M8); R7 (label timing shown
  as the label's own words) is not a check outcome and is tested separately in `test_inc04_unit.py`.
- Cases use invented people and catalogue meals, not real patients. They show that each rule fires as written, not
  that the rules are clinically complete: the graph covers 8 medicines and 9 allergen groups.
- VK1 (warfarin and vitamin K) uses the food-label "high" level (20% of the Daily Value, 24 µg). It still needs a
  pharmacist's review.
- The 190 cases decided by the original team code (`tests/data/legacy_safety_golden.json`) are also re-run in
  `test_inc04_unit.py` and give the same decisions.
""")
