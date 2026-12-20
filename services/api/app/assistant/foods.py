"""Find catalogue meals and foods in a sentence, in English or Egyptian Arabic. Exact names only: what is not matched is
returned as "left over", so an answer can say what it did not understand instead of guessing (rule R8)."""

# ruff: noqa: E501  (Arabic word lists and sentences are wider in characters than on screen)

import re
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from decimal import Decimal

from app.assistant.quick_add import clean
from app.recommend.interfaces import Candidate, CandidateItem

# Everyday words for foods the catalogue stores under a longer name, and Arabic words for names the graph knows
_SAME: dict[str, str] = {
    "rice": "white rice", "milk": "whole milk", "toast": "toasted bread", "egg": "eggs", "بيضه": "بيض", "بيضتين": "بيض",
    "زيت": "زيت عباد الشمس", "لحمه": "لحمة مفرومة", "اللبن": "لبن",
}  # fmt: skip
IN_ENGLISH: dict[str, str] = {
    "سمسم": "sesame", "فول سوداني": "peanut", "سوداني": "peanut", "سمك": "fish", "شوكولاته": "chocolate",
    "جريب فروت": "grapefruit", "سبانخ": "spinach", "بروكلي": "broccoli", "فراوله": "strawberry", "قهوه": "coffee",
    "شاي": "tea", "جبنه": "cheese", "كرنب": "cabbage", "مانجو": "mango", "عنب": "grape", "بطيخ": "watermelon",
    "كاجو": "cashew nut", "عين جمل": "walnut", "بندق": "hazelnut", "فستق": "pistachio nut", "صويا": "soybean",
}  # fmt: skip
_FILLER = frozenset(
    """a an the some of and with or plus i me my we is are it this that for at on in to too also just had have has ate eat
    eating eaten drink drank drinking can could may should if do does ok okay fine good bad allowed safe healthy now
    today yesterday tonight breakfast lunch dinner snack meal food plate bowl cup glass piece pieces slice slices spoon
    spoons tablespoon tablespoons one two three four half g gm gram grams kg take taking while when am on about what how
    many much calories calorie protein energy there any be please you think suggest than then after before was were
    medicine medication pill pills tablet tablets why who where which
    انا و مع او من في علي على ده دي دا هو هي ينفع اقدر ممكن اكل اكلت كلت اشرب شربت فطرت اتغديت اتعشيت النهارده امبارح دلوقتي
    فطار غدا عشا الفطار الغدا العشا الصبح طبق كوبايه معلقه حته قطعه شويه نص جرام جم كيلو هل لو ولا بس كمان كام سعر سعرات حراريه
    فيه فيها عادي كويس وحش امن باخد بتناول واخد دوا دواء الدوا حبايه كان لي عندي خد اخد""".split()
)
_GRAMS = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:g|gm|grams?|جرام|جم)(?!\w)")
_TOKEN = re.compile(r"<\d+(?:\.\d+)?>|[^\W\d_]+(?:'[^\W\d_]+)?")
MAX_WORDS = 6


@dataclass
class Found:
    said: str
    meal: Candidate | None = None
    items: list[CandidateItem] = field(default_factory=list)  # more than one: the word has several meanings
    grams: Decimal | None = None


@dataclass
class Scan:
    found: list[Found] = field(default_factory=list)
    left: list[str] = field(default_factory=list)  # phrases that matched nothing


def _forms(word: str) -> list[str]:
    """The word, without Arabic "and"/"the" in front, and the English singular."""
    out = [word]
    for prefix in ("وال", "بال", "ال", "و", "ب"):
        if re.match(r"[\u0600-\u06FF]", word) and word.startswith(prefix) and len(word) - len(prefix) >= 2:
            out.append(word[len(prefix) :])
    if word.isascii() and len(word) > 3 and word.endswith("s"):
        out += [word[:-1]] + ([word[:-3] + "y"] if word.endswith("ies") else [])
        out += [word[:-2]] if word.endswith("es") else []
    return out


def _key(name: str) -> str:
    return " ".join(_TOKEN.findall(clean(name).replace("'", "").replace("-", " ")))


class FoodIndex:
    def __init__(self, candidates: Sequence[Candidate]) -> None:
        self.meals: dict[str, Candidate] = {}
        self.foods: dict[str, list[CandidateItem]] = defaultdict(list)
        for c in candidates:
            for i in c.items:
                for name in (i.name, i.kg_name or "", *i.aliases):
                    self._food(re.sub(r"\(.*?\)", "", name).split(",")[0], i)
        for c in candidates:
            names = [c.name, re.sub(r"\(.*?\)", "", c.name), c.name_ar or ""]
            names.append(re.split(r"\s(?:with|in)\s|\(", c.name)[0])  # "Koshari", "Bessara with bread" -> "bessara"
            for n in names:
                if (k := _key(n)) and k not in self.foods:
                    self.meals.setdefault(k, c)
        for word, name in _SAME.items():
            for item in list(self.foods.get(_key(name), [])):
                self._food(word, item)

    def _food(self, name: str, item: CandidateItem) -> None:
        k = _key(name)
        if k and all(x.food_id != item.food_id for x in self.foods[k]):
            self.foods[k].append(item)

    def _match(self, words: Sequence[str]) -> Found | None:
        """Exact, trying the simpler forms of the first and the last word."""
        said = " ".join(words)
        for first in _forms(words[0]):
            for last in _forms(words[-1]) if len(words) > 1 else [None]:
                k = " ".join([first, *words[1:-1], last] if last is not None else [first])
                if k in self.foods:
                    return Found(said, items=self.foods[k])
                if k in self.meals:
                    return Found(said, meal=self.meals[k])
        return None

    def scan(self, text: str) -> Scan:
        t = _GRAMS.sub(lambda m: f" <{m[1].replace(',', '.')}> ", clean(text))
        words = _TOKEN.findall(t.replace("'", "").replace("-", " "))
        out, n = Scan(), 0
        pending: Decimal | None = None  # "150 g rice"
        after: Found | None = None  # "rice 150 g"
        rest: list[str] = []
        first: bool | None = None  # the sentence's habit: the amount before the food ("150 g rice") or after it

        def flush() -> None:
            if rest:
                out.left.append(" ".join(rest))
                rest.clear()

        while n < len(words):
            w = words[n]
            if w.startswith("<"):
                flush()
                amount = Decimal(w[1:-1])
                if first is None:
                    first = not out.found or (after is None and self._starts(words[n + 1 :]))
                if not first and after is not None and after.grams is None:
                    after.grams = amount
                else:
                    pending = amount
                after, n = None, n + 1
                continue
            hit, size, known = None, 0, 0
            for size in range(min(MAX_WORDS, len(words) - n), 0, -1):
                part = words[n : n + size]
                if any(p.startswith("<") for p in part):
                    continue
                if hit := self._match(part):
                    break
                if size > 1 and any(" ".join([f, *part[1:]]) in IN_ENGLISH for f in _forms(part[0])):
                    known = size  # "فول سوداني" is peanut, not fava beans and something else
                    break
            if known:
                flush()
                out.left.append(" ".join(words[n : n + known]))
                n, after = n + known, None
                continue
            if hit is not None:
                flush()
                hit = Found(hit.said, hit.meal, list(hit.items), pending)
                pending, after = None, hit if hit.grams is None else None
                if all(not _same(hit, f) for f in out.found):
                    out.found.append(hit)
                n += size
                continue
            if any(f in _FILLER for f in _forms(w)):
                flush()
            else:
                rest.append(w)
                after = None
            n += 1
        flush()
        return out

    def _starts(self, words: Sequence[str]) -> bool:
        words = words[1:] if words and words[0] in ("of", "من") else words
        return any(self._match(words[:size]) for size in range(1, min(MAX_WORDS, len(words)) + 1))


def _same(a: Found, b: Found) -> bool:
    if a.meal or b.meal:
        return bool(a.meal and b.meal and a.meal.meal_id == b.meal.meal_id)
    return {i.food_id for i in a.items} == {i.food_id for i in b.items}


def graph_names(phrase: str) -> Iterable[str]:
    """Names to look a left-over phrase up by in the graph, which knows English names only."""
    words = phrase.split()
    joined = " ".join([*words[:-1], words[-1]])
    yield joined
    for form in _forms(words[-1]):
        yield " ".join([*words[:-1], form])
    for first in _forms(words[0]):
        english = IN_ENGLISH.get(" ".join([first, *words[1:]]))
        if english:
            yield english
