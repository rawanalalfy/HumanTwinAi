"""Fix my plate and Cook with what I have (extra features after INC-08).

Both only read. They use the catalogue's recipes, FoodData Central values and exactly the rules a suggestion goes
through; no language model takes part, and nothing is created or saved until the user logs a meal.

Fix my plate changes amounts, never foods: less of one ingredient, one ingredient left out, a smaller portion, then two
ingredients. It offers no swaps, because no source on file says which food can stand in for another. Every changed meal
is calculated and checked again from the start, and the first one that passes everything is shown.

Two things are never "fixed": a medicine check, because that question belongs to a pharmacist or doctor and trimming a
plate until it slips under a number would work around them; and a dish's own main food (cod in "Baked cod with
potatoes"), because without it the dish is another meal.
"""

import asyncio
import re
import uuid
from collections import Counter
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from decimal import ROUND_DOWN, Decimal
from itertools import combinations, product
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.nutrition.calculator import Item, totals
from app.nutrition.nutrients import CORE
from app.nutrition.service import per_100g
from app.recommend.interfaces import Candidate, Context
from app.recommend.roles import CataloguePlanner, PreferenceRules, RuleSafetyChecker, vitamin_k
from app.safety import checks
from app.safety.checks import OK, Check, try_next, verdict
from app.safety.signature import mentions

STEPS = (Decimal("0.75"), Decimal("0.5"), Decimal("0.25"), Decimal(0))
PORTIONS = (Decimal("0.75"), Decimal("0.5"))
KEEP = Decimal("0.5")  # a change that takes away more than half of the plate is another meal, not a fix
MIN_FOODS = 2
MAX_FULL_CHECKS = 60
_SHARE = {STEPS[0]: "three quarters of the", STEPS[1]: "half the", STEPS[2]: "a quarter of the"}

FixStatus = Literal["fixed", "passes_already", "not_the_plate", "no_fix_found", "check_failed"]


@dataclass(frozen=True)
class Change:
    name: str
    from_grams: Decimal
    to_grams: Decimal


@dataclass(frozen=True)
class Option:
    """New grams for every ingredient, in the recipe's order; 0 leaves it out."""

    grams: tuple[Decimal, ...]
    touched: int  # how many ingredients were changed; a smaller portion counts as one change
    words: str


@dataclass
class FixResult:
    status: FixStatus
    meal: Candidate
    before: list[Check]
    problems: list[str]
    message: str
    after: Candidate | None = None
    checks: list[Check] | None = None
    changes: tuple[Change, ...] = ()
    notes: tuple[str, ...] = ()
    tried: int = 0


def _part(grams: Decimal, share: Decimal) -> Decimal:
    """Rounded down, so a rounded amount never holds more than the amount that was meant."""
    step = Decimal("0.1") if grams < 20 else Decimal(1)
    return (grams * share).quantize(step, rounding=ROUND_DOWN)


# Words of an ingredient's name that say what it is like, not what it is
_LOOKS = {"whole", "white", "brown", "black", "green", "red", "plain", "fresh", "mixed", "cooked", "baked", "grilled",
          "roasted", "boiled", "part", "skim", "leaf"}  # fmt: skip


def short(name: str) -> str:
    """ "White cheese (feta, nearest FDC record)" is "white cheese" in a sentence."""
    text = name.split(" (")[0].split(",")[0].strip()
    return text[:1].lower() + text[1:]


def main_food(meal: Candidate, name: str) -> bool:
    """Is the dish named after this food? What follows "with" in a name goes beside the dish, so it does not count."""
    head = meal.name.split(" with ")[0]
    words = [w for w in re.findall(r"\w+", short(name)) if w not in _LOOKS and len(w) > 2]
    return any(mentions(w, [head]) for w in words)


def _phrase(name: str, share: Decimal) -> str:
    thing = short(name)
    return f"without the {thing}" if share == 0 else f"with {_SHARE[share]} {thing}"


def options(meal: Candidate) -> Iterator[Option]:
    """Every change that is tried, smallest first: fewest ingredients touched, then fewest grams taken away."""
    full = tuple(i.grams for i in meal.items)
    whole = sum(full, Decimal(0))
    fixed = [main_food(meal, i.name) for i in meal.items]
    found: list[Option] = []
    for share in PORTIONS:
        part = "three quarters" if share == STEPS[0] else "half"
        found.append(Option(tuple(_part(g, share) for g in full), 1, f"with {part} of the portion"))
    for count in (1, 2):
        for where in combinations(range(len(full)), count):
            for shares in product(STEPS, repeat=count):
                grams = list(full)
                for n, share in zip(where, shares, strict=True):
                    grams[n] = _part(full[n], share)
                words = " and ".join(_phrase(meal.items[n].name, s) for n, s in zip(where, shares, strict=True))
                found.append(Option(tuple(grams), count, words))
    allowed = [
        o for o in found
        if sum(1 for g in o.grams if g > 0) >= MIN_FOODS and sum(o.grams, Decimal(0)) >= KEEP * whole
        and not any(g == 0 and main for g, main in zip(o.grams, fixed, strict=True))
    ]  # fmt: skip
    yield from sorted(allowed, key=lambda o: (o.touched, whole - sum(o.grams, Decimal(0)), o.words))


def changed(meal: Candidate, grams: Sequence[Decimal], values: Mapping[uuid.UUID, Mapping[str, Decimal]]) -> Candidate:
    items = tuple(replace(i, grams=g) for i, g in zip(meal.items, grams, strict=True) if g > 0)
    calc = [Item(i.name, i.grams, values.get(i.food_id, {})) for i in items]
    return replace(meal, items=items, totals=totals(calc, CORE), vitamin_k=vitamin_k(calc), in_catalogue=False)


def _bad(found: Iterable[Check]) -> list[Check]:
    return [c for c in found if c.result not in OK]


def fix(
    meal: Candidate, catalogue: Sequence[Candidate], values: Mapping[uuid.UUID, Mapping[str, Decimal]], ctx: Context,
    checker: RuleSafetyChecker, rules: PreferenceRules,
) -> FixResult:  # fmt: skip
    """Pure: the same recipe, twin version and day always give the same answer."""
    before = checker.check(meal, ctx).checks
    bad = _bad(before)
    excluded = {x.candidate.slug: x for x in rules.exclude([meal, *catalogue], ctx)[1]}.get(meal.slug)
    problems = [*([excluded.reason] if excluded else []), *(c.text for c in bad)]
    unusable = rules.unusable_rules(ctx, catalogue)

    def stop(status: FixStatus, message: str, tried: int = 0) -> FixResult:
        return FixResult(status, meal, before, problems, message, tried=tried)

    if any(c.result == "ERROR" for c in bad):
        return stop("check_failed", "A check could not run, so no change can be tried. Try again in a moment.")
    if unusable:
        problems.append(f'The app cannot apply your rule "{", ".join(unusable)}".')
        return stop("not_the_plate", "Reword that dietary rule in your preferences first; it is never ignored.")
    if not problems:
        return stop("passes_already", "This meal passes every check as it is. Nothing needs to change.")
    if excluded and excluded.outcome == "REJECTED":
        return stop("not_the_plate", "Changing the amounts does not undo that decision. Ask your dietitian.")
    if any(c.scope == "person" for c in bad):
        return stop("not_the_plate", "This is about your record, not this plate, so no change to the meal settles it.")
    if any(c.check_type == "medicines" for c in bad):
        return stop(
            "not_the_plate", "This is a question for your pharmacist or doctor. The app does not work around it by "
            "changing amounts.",
        )  # fmt: skip
    over = [n for c in bad for n in c.numbers.values() if isinstance(n, dict) and n.get("already_over")]
    if over:
        return stop("not_the_plate", "Today's logged meals are already above it, so no change to this meal helps.")

    tries = [(o, replace(changed(meal, o.grams, values), slug=f"option-{n}")) for n, o in enumerate(options(meal))]
    allowed = {c.slug for c in rules.exclude([*(c for _, c in tries), *catalogue], ctx)[0]}
    blocked: set[tuple[bool, ...]] = set()  # which foods are left decides these two checks, whatever the amounts
    full_checks = 0
    for n, (o, plate) in enumerate(tries, start=1):
        left = tuple(g > 0 for g in o.grams)
        if plate.slug not in allowed or left in blocked:
            continue
        if checks.clinical_limits(ctx.snapshot, plate.totals, ctx.today, ctx.local_date, checker.dri).result not in OK:
            continue
        if full_checks == MAX_FULL_CHECKS:
            return stop("no_fix_found", f"The {n - 1} smallest changes were tried and none passed every check.", n - 1)
        full_checks += 1
        run = checker.check(plate, ctx).checks
        if verdict(run) != "RELEASED":
            if any(c.check_type in ("foods_known", "allergies") for c in _bad(run)):
                blocked.add(left)
            continue
        changes = tuple(
            Change(i.name, i.grams, g) for i, g in zip(meal.items, o.grams, strict=True) if g != i.grams
        )  # fmt: skip
        gone = [c.name for c in changes if c.to_grams == 0]
        notes = []
        if gone and any(c.check_type == "allergies" for c in bad):
            names = " and ".join(short(g) for g in gone)
            notes.append(
                f"Prepare it without {names} from the start: picking a food out of a finished dish does not remove it. "
                "Cross-contact in the kitchen is not known."
            )
        notes.append("The app compared amounts and foods, not taste or cooking.")
        return FixResult(
            "fixed", meal, before, problems, f"{o.words[0].upper()}{o.words[1:]}, {meal.name} passes every check.",
            after=replace(plate, slug=meal.slug), checks=run, changes=changes, notes=tuple(notes), tried=n,
        )  # fmt: skip
    return stop(
        "no_fix_found",
        f"{len(tries)} changes were tried (less of one or two ingredients, or a smaller portion) and none passed "
        "every check. Another meal is the better choice.", len(tries),
    )  # fmt: skip


async def fix_meal(
    db: AsyncSession, meal_id: uuid.UUID, ctx: Context, checker: RuleSafetyChecker, rules: PreferenceRules
) -> FixResult | None:
    catalogue = await CataloguePlanner().candidates(db)
    meal = next((c for c in catalogue if c.meal_id == meal_id), None)
    if meal is None:
        return None
    values = await per_100g(db, [i.food_id for i in meal.items])
    return await asyncio.to_thread(fix, meal, catalogue, values, ctx, checker, rules)


# ---- Cook with what I have -------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class KitchenFood:
    food_id: uuid.UUID
    name: str
    category: str | None
    meals: int  # how many catalogue meals use it


def kitchen(catalogue: Sequence[Candidate]) -> list[KitchenFood]:
    """Every food the catalogue cooks with, once, under the name its recipes use most."""
    names: dict[uuid.UUID, Counter[str]] = {}
    foods = {}
    used: Counter[uuid.UUID] = Counter()
    for c in catalogue:
        for i in c.items:
            names.setdefault(i.food_id, Counter())[i.name] += 1
            foods[i.food_id] = i
        used.update({i.food_id for i in c.items})
    out = [
        KitchenFood(
            food_id=f, name=min(n, key=lambda x: (-n[x], x)), category=foods[f].category, meals=used[f],
        )
        for f, n in names.items()
    ]  # fmt: skip
    return sorted(out, key=lambda f: (f.category or "~", f.name.casefold()))


@dataclass(frozen=True)
class Cookable:
    meal: Candidate
    missing: str | None  # the one ingredient that is not in the kitchen
    checks: tuple[Check, ...]
    reason: str | None  # why it is not offered


@dataclass
class CookResult:
    ready: list[Cookable]
    almost: list[Cookable]
    blocked: list[Cookable]
    message: str | None = None
    fix: str | None = None


def cook(
    catalogue: Sequence[Candidate], have: frozenset[uuid.UUID], ctx: Context, checker: RuleSafetyChecker,
    rules: PreferenceRules,
) -> CookResult:  # fmt: skip
    """Catalogue meals with every ingredient, or all but one, in the kitchen; only those that pass every check."""
    out = CookResult([], [], [])
    unusable = rules.unusable_rules(ctx, catalogue)
    if unusable:
        out.message = f'The app cannot apply your rule "{", ".join(unusable)}". Reword it, then try again.'
        out.fix = "preferences"
        return out
    missing: dict[uuid.UUID, list[str]] = {}
    for c in catalogue:
        lack = list(dict.fromkeys(i.name for i in c.items if i.food_id not in have))
        if len(lack) <= 1 < len(c.items) and (ctx.meal_type is None or ctx.meal_type in c.meal_types):
            missing[c.meal_id] = lack
    near = [c for c in catalogue if c.meal_id in missing]
    if not near:
        return out
    _, excluded = rules.exclude(catalogue, ctx)
    why = {x.candidate.meal_id: x.reason for x in excluded}
    for r in rules.rank(near, ctx):
        c = r.candidate
        lack = missing[c.meal_id]
        one = lack[0] if lack else None
        if c.meal_id in why:
            out.blocked.append(Cookable(c, one, (), why[c.meal_id]))
            continue
        run = checker.check(c, ctx).checks
        bad = _bad(run)
        if not bad:
            (out.almost if lack else out.ready).append(Cookable(c, one, tuple(run), None))
        elif not try_next(run):  # the person's own record, or a tool: every other meal would end the same way
            return CookResult([], [], [], " ".join(x.text for x in bad), next((x.fix for x in bad if x.fix), None))
        else:
            out.blocked.append(Cookable(c, one, tuple(run), " ".join(x.text for x in bad)))
    return out
