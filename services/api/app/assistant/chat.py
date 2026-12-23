"""The assistant (P9; supports UC02, UC11, UC15): one message in, one answer out, in English or Egyptian Arabic.

Fixed rules decide what a message is about. Records and meals become a proposal the user confirms. A question about a
food runs the same checks as every suggestion and shows their results; it never says that a food is safe. A language
model, when one is switched on, is used for two things only: to read a record the rules cannot read (understand.py),
and to word an answer to a general question (general.py). Neither reaches a check.
"""

# ruff: noqa: E501  (Arabic word lists and sentences are wider in characters than on screen)

import asyncio
import re
import uuid
from dataclasses import dataclass, replace
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field, TypeAdapter, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.assistant import general
from app.assistant.arabic import in_arabic
from app.assistant.foods import FoodIndex, Found, Scan, graph_names
from app.assistant.quick_add import clean, language_of
from app.assistant.understand import model_ready, understand
from app.assistant.urgent import urgent
from app.core.config import get_settings
from app.kg.bridge import KnowledgeGraph, get_allergens, get_kg
from app.nutrition.calculator import Item, Total, totals
from app.nutrition.nutrients import CORE
from app.nutrition.service import per_100g
from app.recommend.interfaces import Candidate, CandidateItem, Context
from app.recommend.roles import CataloguePlanner, PreferenceRules, RuleSafetyChecker, vitamin_k
from app.recommend.router import CheckOut, check_out
from app.recommend.service import load_context, today_totals
from app.records.daily import RecordIn
from app.safety.checks import OK, Check
from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from app.twin.service import get_twin, latest_state

_RECORDS: TypeAdapter[list[RecordIn]] = TypeAdapter(list[RecordIn])
PORTION = Decimal(100)  # a single food is checked as 100 g, and the answer says so

Kind = Literal["emergency", "records", "meal", "food_check", "suggest", "day", "link", "general", "not_understood"]
Link = Literal["about", "allergies", "medications", "progress", "meal"]


class ChatFoodOut(BaseModel):
    said: str
    food_id: uuid.UUID
    name: str = Field(description="The FoodData Central record it was matched to; the user confirms it")
    grams: float | None = Field(description="Null when the message did not say: the user fills it in")
    from_recipe: bool = Field(description="The grams are the usual portion of a catalogue recipe, not what was said")


class ChatOut(BaseModel):
    language: Literal["en", "ar"]
    kind: Kind
    text: str
    records: list[RecordIn] = Field(default=[], description="Proposed. POST /daily-records once the user agrees")
    foods: list[ChatFoodOut] = Field(default=[], description="Proposed. The meal form opens with them")
    not_recognised: list[str] = []
    meal_type: Literal["breakfast", "lunch", "dinner", "snack"] | None = None
    checks: list[CheckOut] = Field(default=[], description="For a food question: the checks and their results")
    twin_version: int | None = Field(default=None, description="The twin version the checks used")
    link: Link | None = Field(default=None, description="The screen to open")
    read_by: Literal["rules", "model"] = "rules"


_QUESTION = re.compile(
    r"\?\s*$|^(?:what|how|why|when|where|which|who|can|could|should|may|is|are|do|does|did|will|would|tell me|explain|"
    r"ايه|ازاي|ليه|امتي|هل|ممكن|ينفع|اقدر|كام|فين|عايز اعرف|عاوز اعرف|يعني ايه)(?!\w)"
)
_EXPLAIN = re.compile(
    r"^(?:why|how come|how does|how do|what is|what are|what does|explain|ليه|يعني ايه|ايه هو|ايه هي|ايه فايده|اشرح)(?!\w)"
)
_CAN = re.compile(
    r"(?<!\w)(?:can|could|may|should) i (?:eat|have|drink|take)|(?:is|are) .+ (?:ok|okay|fine|good|bad|safe|allowed)|"
    r"(?<!\w)(?:ينفع|اقدر|ممكن|هل) .*|.*(?:كويس|وحش|امن|مضر)(?:ه)?(?: ليا)?\s*\??$"
)
_SUGGEST = re.compile(
    r"what (?:should|can|could|do|shall) i (?:eat|have|cook|make)(?!\w)|(?:suggest|recommend)|meal idea|"
    r"(?:give|find|show) me (?:a|some|something)? ?(?:meal|food|to eat|breakfast|lunch|dinner|snack)|i(?:'m| am) hungry|"
    r"(?<!\w)(?:اكل|ناكل|افطر|اتغدي|اتعشي) (?:ايه|اي)(?!\w)|اقترح|رشح|ترشح|(?<!\w)جعان"
)
_DAY = re.compile(
    r"what (?:did|have) i (?:eat|eaten|had|have)|how many calories (?:did|have) i|how much did i eat|my (?:progress|day)|"
    r"how am i doing|(?<!\w)اكلت ايه|اكلت كام|تقدمي|ملخص يومي|يومي عامل"
)
_DOSE = re.compile(
    r"(?:stop|skip|change|reduce|increase|double|halve|start|quit|pause)\w* (?:taking )?(?:my |the )?(?:\w+ )?"
    r"(?:medicine|medication|meds|pills?|tablets?|dose|dosage|insulin)|(?:dose|dosage)(?!\w)|"
    r"(?:stop|skip|quit) taking|how (?:many|much) .*(?:pills?|tablets?|mg)(?!\w)|"
    r"(?:اوقف|ابطل|اقلل|ازود|اغير|اسيب) .*(?:دوا|الدوا|العلاج|الجرعه|حبوب|الحبوب)|جرعه|الجرعه"
)
_KCAL = re.compile(r"calorie|kcal|protein|nutrition|سعر|سعرات|بروتين")
_MEAL_TYPE = {
    "breakfast": r"breakfast|فطار|الفطار|افطر|فطرت", "lunch": r"lunch|غدا|الغدا|اتغدي|اتغديت",
    "dinner": r"dinner|عشا|العشا|اتعشي|اتعشيت", "snack": r"snack|سناك",
}  # fmt: skip
_DRUGS_AR = {
    "وارفارين": "warfarin", "ميتفورمين": "metformin", "اتورفاستاتين": "atorvastatin", "سيمفاستاتين": "simvastatin",
    "ليفوثيروكسين": "levothyroxine", "سيبروفلوكساسين": "ciprofloxacin",
}  # fmt: skip

T: dict[str, tuple[str, str]] = {
    "records": ("Is this right? Nothing is saved until you press Save.", "كده صح؟ مش هسجل حاجة غير لما تدوس حفظ."),
    "meal": (
        "I found these foods. Open the form to check them and the grams, then confirm.",
        "لقيت الأكل ده. افتح النموذج، راجعه وراجع الجرامات، وبعدين أكد.",
    ),
    "meal_none": (
        "It sounds like a meal, but I did not recognise the food. Search for it in the meal form.",
        "شكلها وجبة، بس معرفتش الأكل. دور عليه في نموذج الوجبات.",
    ),
    "left": ("I did not recognise: {x}.", "معرفتش: {x}."),
    "allergies": (
        "Allergies decide what can be suggested, so add it on its own screen. Until then it is not counted.",
        "الحساسية بتحدد إيه اللي ينفع يتقترح، فضيفها من شاشتها. لحد ما تضيفها مش محسوبة.",
    ),
    "medications": (
        "Medicines need the exact product, so add it on its own screen. Until then it is not counted.",
        "الدوا محتاج المنتج بالظبط، فضيفه من شاشته. لحد ما تضيفه مش محسوب.",
    ),
    "dose": (
        "I cannot advise on taking, changing or stopping a medicine. Ask your doctor or pharmacist before you change "
        "anything.",
        "مقدرش أنصحك تاخد دوا أو تغيره أو توقفه. اسأل الدكتور أو الصيدلي قبل ما تغير أي حاجة.",
    ),
    "suggest": (
        "I can look for a meal that passes every check on your current twin.",
        "أقدر أدورلك على وجبة تعدي كل الفحوصات على بياناتك الحالية.",
    ),
    "profile": (
        "Fill in your profile first. Without it there is nothing to check a food against.",
        "املا ملفك الأول. من غيره مفيش حاجة أقارن بيها الأكل.",
    ),
    "food_unknown": (
        "I do not know this food, so I cannot check it, and I will not guess. Try its simple name.",
        "معرفش الأكل ده، فمقدرش أفحصه ومش هخمن. جرب اسمه البسيط.",
    ),
    "failed": ("{x} conflicts with your record.", "{x} فيه تعارض مع بياناتك المسجلة."),
    "unclear": ("I cannot clear {x} for you.", "مقدرش أأكد إن {x} مناسب ليك."),
    "nothing": (
        "I found nothing in your record against {x}. This is only what the checks below cover, not a promise that it "
        "suits you.",
        "ملقتش حاجة في بياناتك ضد {x}. ده بس اللي الفحوصات اللي تحت بتغطيه، مش ضمان إنه مناسب ليك.",
    ),
    "portion": (
        "Checked as 100 g. Salt and calories depend on how much you eat, so they were not compared.",
        "اتفحص على أساس ١٠٠ جرام. الملح والسعرات على حسب الكمية، فمتقارنوش.",
    ),
    "medicine_added": (
        "{m} is not in your record, so I used one of its product labels only for this question. Add it, so that "
        "every meal is checked against it.",
        "{m} مش متسجل عندك، فاستخدمت نشرة منتج واحد منه للسؤال ده بس. ضيفه عشان كل الوجبات تتفحص معاه.",
    ),
    "medicine_only": (
        "I can check a food with a medicine. Name both, for example “Can I eat spinach with warfarin?”. Other "
        "questions about a medicine are for your doctor or pharmacist.",
        "أقدر أفحص أكل مع دوا. اكتب الاتنين، مثلا «ينفع آكل سبانخ مع وارفارين؟». أي سؤال تاني عن الدوا يبقى للدكتور أو الصيدلي.",
    ),
    "kcal": ("{x}: {n} kcal in {g} g (USDA FoodData Central).", "{x}: {n} سعر حراري في {g} جرام (USDA FoodData Central)."),
    "kcal_unknown": ("{x}: the energy is not known.", "{x}: السعرات مش معروفة."),
    "day": ("Today you logged {m} meal(s): {n} kcal{least}.", "سجلت النهارده {m} وجبة: {n} سعر حراري{least}."),
    "least": (" at least, because some foods have no value", " على الأقل، لأن فيه أكل ملوش قيمة"),
    "day_none": (
        "No meal is logged for today, so today's total is unknown.",
        "مفيش وجبة متسجلة النهارده، فمجموع اليوم مش معروف.",
    ),
    "general": (
        "This was written by a language model. Nobody checked it, and it is not saved or used anywhere.",
        "الكلام ده كتبه نموذج لغة. محدش راجعه، ومش بيتسجل ولا بيستخدم في أي حاجة.",
    ),
    "cannot": (
        "I cannot answer that. I can save a record (“I slept 6 hours”), prepare a meal (“I ate koshari”), check a food "
        "(“Can I eat tahini?”) or look for a meal (“What should I eat?”).",
        "مقدرش أجاوب على ده. أقدر أسجل («نمت ٦ ساعات»)، وأجهز وجبة («أكلت كشري»)، وأفحص أكل («ينفع آكل طحينة؟»)، "
        "وأدور على وجبة («آكل إيه؟»).",
    ),
}  # fmt: skip


@dataclass
class Say:
    """Wording in one language."""

    ar: bool

    def __call__(self, name: str, **values: Any) -> str:
        return T[name][self.ar].format(**values)


def _meal_type(t: str) -> Any:
    return next((k for k, words in _MEAL_TYPE.items() if re.search(rf"(?<!\w)(?:{words})(?!\w)", t)), None)


def drugs_in(kg: KnowledgeGraph, text: str) -> list[str]:
    """Medicines named in the text: exact ingredient names of the graph, or their Arabic spelling."""
    words = re.findall(r"\w+", clean(text))
    named = {_DRUGS_AR.get(form, form) for w in words if len(w) > 3 for form in (w, re.sub(r"^(?:وال|ال|و)", "", w))}
    if not kg.ok or not named:
        return []
    rows = kg.query(
        "MATCH (d:Drug) WHERE lower(d.name) IN $names RETURN DISTINCT d.name AS n", {"names": sorted(named)}
    )
    return sorted(str(r["n"]) for r in rows)


def _without(text: str, names: list[str]) -> str:
    """The text without the medicine names, so that they are not looked up as foods."""
    arabic = [a for a, e in _DRUGS_AR.items() if e in {n.lower() for n in names}]
    out = clean(text)
    for n in [*(x.lower() for x in names), *arabic]:
        out = re.sub(rf"(?<!\w)(?:(?:وال|ال|و)?{re.escape(n)}|(?:وال|ال|و){re.escape(n[1:])})(?!\w)" if n.startswith("و")
                     else rf"(?<!\w)(?:وال|ال|و)?{re.escape(n)}(?!\w)", " ", out)  # fmt: skip
    return out


# ---- food questions --------------------------------------------------------------------------------------------------


@dataclass
class Subject:
    name: str
    candidate: Candidate
    in_catalogue: bool  # its ingredients are on file
    is_meal: bool


async def _one_food(db: AsyncSession, item: CandidateItem) -> Candidate:
    values = (await per_100g(db, [item.food_id])).get(item.food_id, {})
    calc = [Item(item.name, PORTION, values)]
    return Candidate(
        meal_id=uuid.uuid4(), slug="question", name=item.name, name_ar=None, cuisine=None, meal_types=(), tags=(),
        cost_level=None, reviewed=False, source=None, items=(replace(item, grams=PORTION),),
        totals=totals(calc, CORE), vitamin_k=vitamin_k(calc), in_catalogue=False,
    )  # fmt: skip


def _graph_food(kg: KnowledgeGraph, phrase: str) -> Subject | None:
    """A food only the graph knows: its name is certain, its ingredients and nutrients are not."""
    for name in dict.fromkeys(graph_names(phrase)):
        r = kg.resolve_food(name)
        if r["status"] == "RESOLVED":
            shown, entity = phrase, r["entity"]
            item = CandidateItem(
                name=shown, grams=PORTION, food_id=uuid.uuid4(), fdc_id="", fdc_name=shown, category=None,
                kg_id=entity["id"], kg_name=entity["name"],
            )  # fmt: skip
            c = Candidate(
                meal_id=uuid.uuid4(), slug="question", name=shown, name_ar=None, cuisine=None, meal_types=(), tags=(),
                cost_level=None, reviewed=False, source=None, items=(item,), totals=totals([Item(shown, PORTION, {})]),
                vitamin_k=Total("vitamin_k", None, [shown]), in_catalogue=False,
            )  # fmt: skip
            return Subject(shown, c, in_catalogue=False, is_meal=False)
    return None


def _named_allergy(phrase: str, ctx: Context) -> Check | None:
    """The phrase itself names a recorded allergy ("nuts", "shellfish")."""
    table = get_allergens()
    groups = {g for name in graph_names(phrase) if (g := table.match(name))}
    words = {clean(n) for n in graph_names(phrase)}
    for a in ctx.snapshot["allergies"]["items"]:
        if (a.get("kg_group") and a["kg_group"] in groups) or clean(a["allergen"]) in words:
            text = f'You recorded an allergy to {a["allergen"]}, and "{phrase}" names it.'
            return Check("allergies", "FAILED", text, rule="R1")
    return None


def check_subject(checker: RuleSafetyChecker, rules: PreferenceRules, s: Subject, ctx: Context) -> list[Check]:
    """The ordinary checks, adjusted for a question: a lone food has no amount, and a food that is only in the graph has
    no ingredient list, so an allergy can be found in it but never cleared."""
    run = {c.check_type: c for c in checker.check(s.candidate, ctx).checks}
    allergy, medicine, limits = run["allergies"], run["medicines"], run["clinical_limits"]
    if not s.in_catalogue and allergy.result == "PASSED":
        allergy = Check(
            "allergies", "UNRESOLVED", f'Only the name "{s.name}" is known here, not what it contains, so it cannot be '
            "cleared for your recorded allergies.", rule="R2", trace=allergy.trace,
        )  # fmt: skip
    allergy.trace = allergy.trace or run["foods_known"].trace  # the graph request that answered it
    out = [allergy, medicine]
    person = limits.result == "UNRESOLVED" and limits.scope == "person" and not limits.ask  # a condition or pregnancy
    if s.is_meal or person:
        out.append(limits)
    if s.in_catalogue:
        broken = next(
            (x.reason for x in rules.exclude([s.candidate], ctx)[1] if x.outcome in ("RULE_EXCLUDED", "REJECTED")), None
        )
        if broken:
            out.insert(0, Check("foods_known", "FAILED", broken))
    elif ctx.snapshot["preferences"].get("dietary_rule"):
        text = f'It is not known whether "{s.name}" fits your dietary rules.'
        out.insert(0, Check("foods_known", "UNRESOLVED", text))
    return out


async def _food_question(
    db: AsyncSession, user_id: uuid.UUID, text: str, scan: Scan, drugs: list[str], at: datetime, say: Say,
    catalogue: list[Candidate],
) -> ChatOut:  # fmt: skip
    language = language_of(text)
    out = ChatOut(language=language, kind="food_check", text="")
    state = await latest_state(db, (await get_twin(db, user_id)).twin_id)
    if state is None:
        out.kind, out.text, out.link = "link", say("profile"), "about"
        return out
    ctx = await load_context(db, user_id, {"local_date": at.date().isoformat()})
    kg = get_kg()
    notes: list[str] = []

    recorded = {str(m["name"]).lower() for m in ctx.snapshot["medications"]}
    recorded |= {str(m.get("drug_id") or "").lower() for m in ctx.snapshot["medications"]}
    extra = []
    for d in drugs:
        timing = await asyncio.to_thread(kg.timing, {"name": d, "route": "oral"}) if kg.ok else {}
        drug_id = ((timing.get("drug") or {}).get("entity") or {}).get("id", "")
        if d.lower() in recorded or (drug_id and drug_id.lower() in recorded):
            continue
        options = timing.get("product_options") or []
        extra.append({"name": d, "route": "oral", "product_set_id": options[0]["set_id"] if options else None})
        arabic = next((a for a, e in _DRUGS_AR.items() if e == d.lower()), d)
        notes.append(say("medicine_added", m=arabic if say.ar else d))
    if extra:  # for this question only; nothing is saved
        ctx = replace(ctx, snapshot={**ctx.snapshot, "medications": [*ctx.snapshot["medications"], *extra]})

    subjects: list[Subject] = []
    for f in scan.found:
        if f.meal is not None:
            subjects.append(Subject(f.meal.name_ar if say.ar and f.meal.name_ar else f.meal.name, f.meal, True, True))
        else:
            subjects += [Subject(f.said, await _one_food(db, i), True, False) for i in f.items]
    results: list[Check] = []
    named: list[str] = []
    for phrase in scan.left:
        hit = _named_allergy(phrase, ctx)
        found = await asyncio.to_thread(_graph_food, kg, phrase) if kg.ok else None
        if hit is not None:
            results.append(hit)
            named.append(phrase)
        elif found is not None:
            subjects.append(found)
        else:
            out.not_recognised.append(phrase)
    if not subjects and not named:
        out.kind = "not_understood"
        out.text = say("food_unknown")
        return out

    dri = get_dri()
    checker, rules = RuleSafetyChecker(KnowledgeEvidence(kg), dri), PreferenceRules(dri)
    rules_pool = rules.unusable_rules(ctx, catalogue)
    for s in subjects:
        results += await asyncio.to_thread(check_subject, checker, rules, s, ctx)
    if rules_pool:
        text_rule = f'Your dietary rule "{", ".join(rules_pool)}" cannot be applied by the app, so it was not checked.'
        results.append(Check("foods_known", "UNRESOLVED", text_rule))

    names = " + ".join(dict.fromkeys([*(s.name for s in subjects), *named]))
    verdict = {c.result for c in results}
    head = (
        "failed" if "FAILED" in verdict else "nothing" if verdict <= set(OK) and not out.not_recognised else "unclear"
    )
    lines = [say(head, x=names[:1].upper() + names[1:])]
    why = "FAILED" if head == "failed" else None
    if say.ar:
        for c in results:
            c.text, c.notes = in_arabic(c.text), [in_arabic(n) for n in c.notes]
    lines += [c.text for c in results if (c.result == why if why else c.result not in OK)]
    if out.not_recognised:
        lines.append(say("left", x=", ".join(out.not_recognised)))
    if any(not s.is_meal for s in subjects):
        notes.append(say("portion"))
    out.text = "\n".join(dict.fromkeys([*lines, *notes]))
    merged = {(c.check_type, c.text): c for c in results}
    out.checks = [check_out(c.as_dict() | {"trace": len(c.trace)}) for c in merged.values()]
    out.twin_version = ctx.version
    if extra:
        out.link = "medications"
    elif fix := next((c.fix for c in results if c.ask and c.fix in ("about", "allergies", "medications")), None):
        out.link = fix
    return out


# ---- meals and the day -----------------------------------------------------------------------------------------------


def _proposal(found: list[Found]) -> list[ChatFoodOut]:
    out: dict[uuid.UUID, ChatFoodOut] = {}
    for f in found:
        rows = (
            [(i, float(i.grams), True) for i in f.meal.items]
            if f.meal is not None
            else [(f.items[0], float(f.grams) if f.grams else None, False)]
        )
        for item, grams, from_recipe in rows:
            if item.food_id in out:
                both = out[item.food_id].grams
                out[item.food_id].grams = both + grams if both is not None and grams is not None else None
                continue
            out[item.food_id] = ChatFoodOut(
                said=f.said, food_id=item.food_id, name=item.fdc_name, grams=grams, from_recipe=from_recipe
            )
    return list(out.values())


async def _energy(db: AsyncSession, scan: Scan, say: Say) -> str:
    lines = []
    for f in scan.found:
        if f.meal is not None:
            name, grams = f.meal.name, sum(float(i.grams) for i in f.meal.items)
            total = f.meal.totals["energy_kcal"]
        else:
            item, amount = f.items[0], f.grams or PORTION
            values = (await per_100g(db, [item.food_id])).get(item.food_id, {})
            name, grams = item.fdc_name, float(amount)
            total = totals([Item(name, amount, values)], ("energy_kcal",))["energy_kcal"]
        known = total.complete and total.value is not None
        lines.append(
            say("kcal", x=name, n=f"{float(total.value or 0):.0f}", g=f"{grams:g}") if known
            else say("kcal_unknown", x=name)
        )  # fmt: skip
    return "\n".join(lines)


async def _today(db: AsyncSession, user_id: uuid.UUID, at: datetime, say: Say) -> str:
    total, count = await today_totals(db, user_id, at.date())
    energy = total["energy_kcal"]
    if not count or energy.value is None:
        return say("day_none")
    return say("day", m=count, n=f"{float(energy.value):,.0f}", least="" if energy.complete else say("least"))


# ---- the answer ------------------------------------------------------------------------------------------------------


async def reply(db: AsyncSession, user_id: uuid.UUID, text: str, at: datetime) -> ChatOut:
    language, t = language_of(text), clean(text)
    say = Say(language == "ar")

    def answer(kind: Kind, words: str, **more: Any) -> ChatOut:
        return ChatOut(language=language, kind=kind, text=words, **more)

    if (warning := urgent(text)) is not None:
        return answer("emergency", warning)
    if _DOSE.search(t):
        return answer("link", say("dose"), link="medications")
    if _DAY.search(t):
        return answer("day", await _today(db, user_id, at, say), link="progress")

    catalogue = await CataloguePlanner().candidates(db)
    index = FoodIndex(catalogue)
    asks = bool(_QUESTION.search(t) or _CAN.search(t))
    if asks or _SUGGEST.search(t):
        drugs = await asyncio.to_thread(drugs_in, get_kg(), text)
        scan = index.scan(_without(text, drugs))
        if _SUGGEST.search(t) and not drugs:
            return answer("suggest", say("suggest"), meal_type=_meal_type(t))
        if _KCAL.search(t) and scan.found and not _CAN.search(t):
            return answer("general", await _energy(db, scan, say), not_recognised=scan.left)
        if drugs and not scan.found and not scan.left:
            return answer("not_understood", say("medicine_only"))
        if (drugs or scan.found or _CAN.search(t)) and not (_EXPLAIN.search(t) and not drugs):
            return await _food_question(db, user_id, text, scan, drugs, at, say, catalogue)
        if model_ready(get_settings()):
            words = await general.gateway().answer(text)
            if words is not None:
                return answer("general", f"{words}\n\n{say('general')}", read_by="model")
        return answer("not_understood", say("cannot"))

    read = await understand(text, at)
    try:
        records = _RECORDS.validate_python(read.records)
    except ValidationError as exc:
        reason = str(exc.errors()[0]["msg"]).removeprefix("Value error, ")
        return answer("not_understood", reason, read_by=read.read_by)
    if read.hint == "allergy":
        return answer("link", say("allergies"), link="allergies", records=records, read_by=read.read_by)
    if read.hint == "medicine":
        return answer("link", say("medications"), link="medications", records=records, read_by=read.read_by)
    if read.hint == "meal":
        scan = index.scan(text)
        foods = _proposal(scan.found)
        words = say("meal") if foods else say("meal_none")
        if foods and scan.left:
            words = f"{words} {say('left', x=', '.join(scan.left))}"
        return answer(
            "meal", words, foods=foods, not_recognised=scan.left, meal_type=_meal_type(t), link="meal",
            records=records, read_by=read.read_by,
        )  # fmt: skip
    if records:
        return answer("records", say("records"), records=records, read_by=read.read_by)
    scan = index.scan(text)
    if scan.found and not scan.left:  # only food names: "rice 150 g, chicken 100 g"
        return answer("meal", say("meal"), foods=_proposal(scan.found), meal_type=_meal_type(t), link="meal")
    generic = not read.reason or read.reason.startswith(("I did not understand", "مفهمتش"))
    return answer("not_understood", say("cannot") if generic else str(read.reason), read_by=read.read_by)
