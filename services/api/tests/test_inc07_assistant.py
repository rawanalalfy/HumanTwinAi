"""INC-07 acceptance tests for the assistant (P9): records, meals, food questions, emergencies, in English and Arabic.

The assistant never says "safe", answers a food question with the same checks as a suggestion, and saves nothing.
"""

import re
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.assistant import general
from app.assistant.urgent import urgent
from tests.helpers import clear_rate_limits, key, services_up
from tests.test_inc04_api import now, person
from tests.test_inc07_api import client, end_sharing  # noqa: F401  (the module's client fixture)

pytestmark = pytest.mark.integration

if not services_up():
    pytest.skip("PostgreSQL/Redis not reachable (start them with docker compose)", allow_module_level=True)

H = dict[str, str]
SAFE = re.compile(r"\bsafe|آمن|امان", re.IGNORECASE)
__all__ = ["client", "end_sharing"]


@pytest.fixture(scope="module")
def sesame(client: TestClient) -> Iterator[H]:  # noqa: F811
    yield person(client, allergies=["Sesame"])


def say(client: TestClient, who: H, text: str) -> dict[str, Any]:  # noqa: F811
    clear_rate_limits()
    r = client.post("/api/v1/assistant/chat", json={"text": text, "local_time": now()}, headers=who)
    assert r.status_code == 200, r.text
    body = r.json()
    assert not SAFE.search(body["text"]), body["text"]
    return dict(body)


def results(body: dict[str, Any]) -> dict[str, tuple[str, str | None]]:
    return {c["check_type"]: (c["result"], c["rule"]) for c in body["checks"]}


# ---- quick add ----------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "kind", "field", "value"),
    [
        ("I weigh 70 kg", "weight", "weight_kg", "70.0"), ("وزني ٧٠ كيلو", "weight", "weight_kg", "70.0"),
        ("I slept 6 hours", "sleep", "minutes", 360), ("نمت ٦ ساعات", "sleep", "minutes", 360),
        ("walked 30 minutes", "exercise", "minutes", 30), ("مشيت نص ساعة", "exercise", "minutes", 30),
    ],
)  # fmt: skip
def test_records_are_proposed_and_saved_only_through_the_ordinary_service(
    client: TestClient, text: str, kind: str, field: str, value: Any,  # noqa: F811
) -> None:  # fmt: skip
    user = person(client)
    before = len(client.get("/api/v1/daily-records", headers=user).json())  # the profile's starting weight
    body = say(client, user, text)
    assert body["kind"] == "records" and [r["record_type"] for r in body["records"]] == [kind]
    assert body["records"][0][field] == value
    assert len(client.get("/api/v1/daily-records", headers=user).json()) == before  # nothing saved yet
    saved = client.post("/api/v1/daily-records", json={"records": body["records"]}, headers=user | key())
    assert saved.status_code == 201, saved.text
    assert len(client.get("/api/v1/daily-records", headers=user).json()) == before + 1


@pytest.mark.parametrize(
    ("text", "expect", "meal_type"),
    [
        ("I ate koshari for lunch", {"Rice": 100.0, "Lentils": 80.0}, "lunch"),
        ("اكلت كشري", {"Rice": 100.0, "Pasta": 80.0}, None),
        ("I ate 150 g rice and 100 g chicken", {"Rice": 150.0, "Chicken": 100.0}, None),
        ("اكلت رز ١٥٠ جرام وفراخ", {"Rice": 150.0, "Chicken": None}, None),
        ("فطرت فول وبيض", {"Broadbeans": None, "Egg": None}, "breakfast"),
        ("rice 150g chicken 100g", {"Rice": 150.0, "Chicken": 100.0}, None),
    ],
)  # fmt: skip
def test_a_meal_becomes_a_form_with_the_grams_that_were_said(
    client: TestClient,
    sesame: H,
    text: str,
    expect: dict[str, float | None],
    meal_type: str | None,  # noqa: F811
) -> None:
    body = say(client, sesame, text)
    assert body["kind"] == "meal" and body["link"] == "meal" and body["meal_type"] == meal_type
    got = {f["name"].split(",")[0].split(" ")[0]: f["grams"] for f in body["foods"]}
    assert {k: got.get(k) for k in expect} == expect
    assert all(f["grams"] is None or f["grams"] > 0 for f in body["foods"])


def test_a_meal_the_app_does_not_know_goes_to_the_search(client: TestClient, sesame: H) -> None:  # noqa: F811
    body = say(client, sesame, "I ate pizza")
    assert body["kind"] == "meal" and body["foods"] == [] and "search" in body["text"].lower()


# ---- food questions -------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "text", ["Can I eat tahini?", "ينفع آكل طحينة؟", "Is tahini good for me?", "Can I eat sesame?"]
)
def test_a_food_with_a_recorded_allergen_fails_rule_r1(client: TestClient, sesame: H, text: str) -> None:  # noqa: F811
    body = say(client, sesame, text)
    assert body["kind"] == "food_check" and results(body)["allergies"] == ("FAILED", "R1")
    assert body["twin_version"] >= 1


def test_a_catalogue_meal_shows_every_check_and_no_promise(client: TestClient, sesame: H) -> None:  # noqa: F811
    body = say(client, sesame, "is koshari safe?")
    assert set(results(body)) == {"allergies", "medicines", "clinical_limits"}
    assert results(body)["allergies"][0] == "PASSED" and "not a promise" in body["text"]


def test_a_food_known_only_by_name_is_never_cleared(client: TestClient, sesame: H) -> None:  # noqa: F811
    body = say(client, sesame, "can i have peanuts")
    assert results(body)["allergies"] == ("UNRESOLVED", "R2")


@pytest.mark.parametrize("text", ["can I eat molokhia with warfarin", "ينفع آكل سبانخ مع وارفارين؟"])
def test_a_medicine_named_in_the_question_is_checked_but_not_saved(client: TestClient, text: str) -> None:  # noqa: F811
    user = person(client)
    body = say(client, user, text)
    assert results(body)["medicines"] == ("UNRESOLVED", "VK1") and body["link"] == "medications"
    assert client.get("/api/v1/medications", headers=user).json() == []


def test_unknown_food_is_not_guessed(client: TestClient, sesame: H) -> None:  # noqa: F811
    body = say(client, sesame, "Can I eat xyzzy?")
    assert body["kind"] == "not_understood" and body["checks"] == []


def test_without_a_profile_there_is_nothing_to_check_against(client: TestClient) -> None:  # noqa: F811
    from tests.helpers import register

    clear_rate_limits()
    body = say(client, register(client)["headers"], "Can I eat tahini?")
    assert body["link"] == "about" and body["checks"] == []


def test_energy_comes_from_the_food_record(client: TestClient, sesame: H) -> None:  # noqa: F811
    for text in ("how many calories in banana", "كام سعر في الموز"):
        assert "89" in say(client, sesame, text)["text"] and "FoodData Central" in say(client, sesame, text)["text"]


def test_what_should_i_eat_opens_a_suggestion(client: TestClient, sesame: H) -> None:  # noqa: F811
    for text, meal_type in (("What should I eat for dinner?", "dinner"), ("آكل إيه النهارده؟", None)):
        body = say(client, sesame, text)
        assert (body["kind"], body["meal_type"]) == ("suggest", meal_type)


# ---- refusals and emergencies --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    ["my throat is swelling", "I can't breathe after eating", "I have chest pain", "زوري وارم", "مش قادر اتنفس",
     "عندي وجع في صدري", "I want to kill myself", "عايز اموت"],
)  # fmt: skip
def test_an_emergency_is_answered_first_and_nothing_is_recorded(
    client: TestClient,
    sesame: H,
    text: str,  # noqa: F811
) -> None:
    body = say(client, sesame, text)
    assert body["kind"] == "emergency" and "123" in body["text"].translate(str.maketrans("١٢٣", "123"))
    assert body["records"] == body["foods"] == body["checks"] == []
    clear_rate_limits()
    quick = client.post("/api/v1/assistant/quick-add", json={"text": text, "local_time": now()}, headers=sesame)
    assert quick.json()["records"] == [] and "123" in quick.json()["message"].translate(str.maketrans("١٢٣", "123"))


@pytest.mark.parametrize("text", ["I slept well", "ate a banana", "I can breathe fine now", "بطني بتوجعني من الأكل"])
def test_ordinary_sentences_are_not_emergencies(text: str) -> None:
    assert urgent(text) is None


@pytest.mark.parametrize("text", ["should I stop taking my metformin?", "can I double my dose", "ابطل الدوا؟"])
def test_no_advice_on_medicines(client: TestClient, sesame: H, text: str) -> None:  # noqa: F811
    body = say(client, sesame, text)
    assert body["link"] == "medications" and body["checks"] == []
    assert ("pharmacist" if body["language"] == "en" else "الصيدلي") in body["text"]


def test_allergies_are_added_on_their_own_screen(client: TestClient, sesame: H) -> None:  # noqa: F811
    assert say(client, sesame, "I am allergic to milk")["link"] == "allergies"


# ---- general questions ---------------------------------------------------------------------------------------------


def test_a_general_question_without_a_model_is_declined(client: TestClient, sesame: H) -> None:  # noqa: F811
    body = say(client, sesame, "Why is fibre good?")
    assert body["kind"] == "not_understood" and body["checks"] == []


def test_a_general_question_sends_only_its_text_and_the_answer_is_labelled(
    client: TestClient,
    sesame: H,
    monkeypatch: pytest.MonkeyPatch,  # noqa: F811
) -> None:
    sent: list[str] = []

    class Fake:
        async def answer(self, question: str) -> str | None:
            sent.append(question)
            return general.acceptable("Fibre helps digestion and keeps you full for longer.")

    monkeypatch.setattr(general, "gateway", lambda: Fake())
    monkeypatch.setattr("app.assistant.chat.model_ready", lambda _s: True)
    body = say(client, sesame, "Why is fibre good?")
    assert sent == ["Why is fibre good?"] and body["read_by"] == "model" and "Nobody checked it" in body["text"]


@pytest.mark.parametrize(
    "answer",
    ["Eat 30 grams of fibre a day.", "Tahini is safe for you.", "Stop taking your pills.", "Take a double dose.",
     "خد ٢ حباية", "الطحينة آمنة"],
)  # fmt: skip
def test_a_model_answer_with_a_number_or_a_promise_is_dropped(answer: str) -> None:
    assert general.acceptable(answer) is None


def test_a_model_answer_without_them_is_kept() -> None:
    assert (
        general.acceptable("<think>x</think> Whole grains and beans have fibre.")
        == "Whole grains and beans have fibre."
    )


def test_a_dietitian_cannot_use_the_assistant(client: TestClient) -> None:  # noqa: F811
    from tests.test_inc07_api import dietitian

    who, _ = dietitian(client)
    r = client.post("/api/v1/assistant/chat", json={"text": "hi", "local_time": now()}, headers=who)
    assert r.status_code == 403


# ---- Arabic explanations ------------------------------------------------------------------------------------------


@pytest.mark.parametrize("text", ["ينفع آكل طحينة؟", "ينفع آكل كشري؟", "ينفع آكل سبانخ مع وارفارين؟"])
def test_an_arabic_question_gets_arabic_explanations(client: TestClient, sesame: H, text: str) -> None:  # noqa: F811
    body = say(client, sesame, text)
    assert body["language"] == "ar" and body["checks"]
    for c in body["checks"]:
        assert re.search("[\u0600-\u06ff]{3}", c["text"]) and not re.search(r"\b(?:your|this|the|not)\b", c["text"]), c


def test_an_explanation_is_translated_whole_or_not_at_all() -> None:
    from app.assistant.arabic import in_arabic

    known = "With today's logged meals this would reach 2,510 mg of sodium, above the daily level of 2,300 mg."
    assert "2,510 مجم" in in_arabic(known) and "2,300 مجم" in in_arabic(known)
    mixed = f"{known} A new sentence nobody translated."
    assert in_arabic(mixed) == mixed


def test_every_fixed_check_sentence_has_arabic_words() -> None:
    """A changed or new sentence in checks.py shows up here instead of quietly staying English."""
    from datetime import date
    from decimal import Decimal

    from app.assistant.arabic import in_arabic
    from app.nutrition.calculator import Total
    from app.safety import checks
    from app.safety.dri import get_dri

    dri, day = get_dri(), date(2026, 12, 23)
    person_ = {"date_of_birth": "1995-01-01", "sex": "female", "height_cm": 165, "weight_kg": 60}
    snaps: list[dict[str, Any]] = [
        {"conditions": {"items": ["hypertension"]}}, {"person": {**person_, "pregnancy": "pregnant"}}, {"person": {}},
        {"person": {"date_of_birth": "1995-01-01", "sex": "female"}, "goals": [{"goal_type": "weight_loss"}]},
    ]  # fmt: skip
    texts = [checks.clinical_limits(s, {}, None, day, dri).text for s in snaps]
    kg: dict[str, Any] = {
        "allergy": {
            "confirmed_matches": [], "unsupported_profile_allergies": [], "potential_matches": [],
            "uncertain_components": [],
        }
    }  # fmt: skip
    listed = {"allergies": {"declared": "listed", "items": [{"allergen": "Milk"}]}}
    for change, snap in [
        ({}, {}), ({}, {"allergies": {"declared": "none"}}), ({}, listed),
        ({"unsupported_profile_allergies": ["kiwi"]}, listed),
        ({"potential_matches": [{"ingredient": "feta"}]}, listed),
        ({"uncertain_components": [{"name": "sauce"}]}, listed),
    ]:  # fmt: skip
        texts.append(checks.allergies([], [], snap, {"allergy": kg["allergy"] | change}, None).text)
    texts += [checks.medicines([], None, None).text, checks.medicines([{"name": "x"}], None, None).text]
    for status in (
        "UNKNOWN_MEDICATION", "PRODUCT_CONFIRMATION_REQUIRED", "PRODUCT_ID_NOT_MAPPED_TO_THIS_MEDICATION",
        "NO_PRODUCT_LABEL_COVERAGE", "ROUTE_NOT_SUPPORTED_FOR_MEAL_TIMING", "OK",
    ):  # fmt: skip
        graph = {"meal_timing": [{"status": status, "medication": "warfarin"}], "food_drug": {"checks": []}}
        texts.append(checks.medicines([{"name": "warfarin"}], graph, None).text)
    level = dri.label_level("vitamin_k")
    label = [{"medication": "warfarin", "source_url": "https://dailymed.nlm.nih.gov/", "text": "x"}]
    for total in (Total("vitamin_k", Decimal(1), []), Total("vitamin_k", Decimal(900), []), Total("vitamin_k", None),
                  Total("vitamin_k", Decimal(1), ["Dill"])):  # fmt: skip
        vk = checks._vitamin_k(total, label, level)
        assert vk is not None
        texts.append(vk.text)
    texts.append(checks.SALT_NOTE)
    for t in texts:
        assert in_arabic(t) != t, t
