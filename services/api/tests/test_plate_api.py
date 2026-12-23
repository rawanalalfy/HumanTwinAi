"""Fix my plate and Cook with what I have: the real checks, on the real catalogue and graph."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import clear_rate_limits, key, services_up

pytestmark = pytest.mark.integration

if not services_up():
    pytest.skip("PostgreSQL/Redis not reachable (start them with docker compose)", allow_module_level=True)

from tests.test_extras_api import add_warfarin, client, now  # noqa: E402, F401
from tests.test_inc04_api import log_salt  # noqa: E402
from tests.test_inc06_api import PEANUT_MEAL, person  # noqa: E402

OK = ("PASSED", "NOT_APPLICABLE")


@pytest.fixture(autouse=True)
def no_limits() -> None:
    clear_rate_limits()


def catalogue(c: TestClient, h: dict[str, str]) -> dict[str, Any]:
    return {m["name"]: m for m in c.get("/api/v1/catalogue", headers=h).json()}


def fix(c: TestClient, h: dict[str, str], meal: str) -> dict[str, Any]:
    body = {"catalogue_meal_id": catalogue(c, h)[meal]["catalogue_meal_id"], "local_time": now()}
    r = c.post("/api/v1/plate/fix", json=body, headers=h)
    assert r.status_code == 200, r.text
    out: dict[str, Any] = r.json()
    said = [*out["problems"], *out["notes"], out["message"], *(c["text"] for c in out["changed_checks"])]
    assert "safe" not in " ".join(said).casefold()  # a cited study's own title may hold the word
    return out


def sodium(totals: dict[str, Any]) -> float:
    return float(next(n["value"] for n in totals["nutrients"] if n["key"] == "sodium"))


def saltiest(c: TestClient, h: dict[str, str]) -> dict[str, Any]:
    meals = [m for m in catalogue(c, h).values() if m["totals"]["complete"] and len(m["items"]) > 3]
    found: dict[str, Any] = max(meals, key=lambda m: sodium(m["totals"]))
    return found


def test_an_allergen_is_left_out_never_only_reduced(client: TestClient) -> None:  # noqa: F811
    h = person(client, ["peanuts"])
    out = fix(client, h, PEANUT_MEAL)
    assert out["status"] == "fixed", out
    assert any("peanut" in p.casefold() for p in out["problems"])
    assert len(out["changes"]) == 1 and out["changes"][0]["to_grams"] == 0
    assert "peanut" in out["changes"][0]["name"].casefold() and "ithout the" in out["message"]
    assert not any("peanut" in i["name"].casefold() for i in out["changed_items"])
    assert all(c["result"] in OK for c in out["changed_checks"])
    assert {c["check_type"] for c in out["changed_checks"]} == {c["check_type"] for c in out["checks"]}
    assert any("from the start" in n for n in out["notes"])


def test_sodium_is_brought_under_the_level_with_the_smallest_change(client: TestClient) -> None:  # noqa: F811
    h = person(client)
    meal = saltiest(client, h)
    hit = client.get("/api/v1/foods/search", params={"q": "feta"}, headers=h).json()["results"][0]
    r = client.post("/api/v1/meals/preview", json={"items": [{"food_id": hit["food_id"], "grams": 100}]}, headers=h)
    room = 2300 - sodium(meal["totals"]) + 60  # the meal then takes the day 60 mg over the level
    log_salt(client, h, round(room / sodium(r.json().get("totals", r.json())) * 100))
    out = fix(client, h, meal["name"])
    assert out["status"] == "fixed", out
    assert any("sodium" in p for p in out["problems"])
    assert sodium(out["changed_totals"]) < sodium(meal["totals"])
    assert all(c["result"] in OK for c in out["changed_checks"])
    # the numbers belong to the changed grams, calculated by the same service a logged meal uses
    r = client.post("/api/v1/meals/preview", headers=h, json={
        "items": [{"food_id": i["food_id"], "grams": i["grams"]} for i in out["changed_items"]]})  # fmt: skip
    assert r.status_code == 200, r.text
    totals = r.json().get("totals", r.json())
    assert sodium(totals) == pytest.approx(sodium(out["changed_totals"]), abs=0.2)


def test_what_a_plate_cannot_fix_is_said_plainly(client: TestClient) -> None:  # noqa: F811
    h = person(client)
    assert fix(client, h, PEANUT_MEAL)["status"] == "passes_already"
    log_salt(client, h, 300)  # the day is over the level before the meal
    over = fix(client, h, PEANUT_MEAL)
    assert over["status"] == "not_the_plate" and not over["changed_items"] and "already" in over["message"]
    unknown = fix(client, person(client, allergies=None) | {}, PEANUT_MEAL)
    assert unknown["status"] == "passes_already"
    condition = person(client, conditions={"declared": "listed", "items": ["chronic kidney disease"]})
    assert fix(client, condition, PEANUT_MEAL)["status"] == "not_the_plate"


def test_fix_needs_a_catalogue_meal_and_saves_nothing(client: TestClient) -> None:  # noqa: F811
    h = person(client, ["peanuts"])
    before = client.get("/api/v1/twin", headers=h).json()
    fix(client, h, PEANUT_MEAL)
    assert client.get("/api/v1/twin", headers=h).json() == before
    body = {"catalogue_meal_id": "00000000-0000-0000-0000-000000000000", "local_time": now()}
    assert client.post("/api/v1/plate/fix", json=body, headers=h).status_code == 404
    assert client.post("/api/v1/plate/fix", json=body).status_code == 401


def test_graph_off_is_never_a_fix(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    from app.safety.evidence import KnowledgeEvidence

    h = person(client, ["peanuts"])
    monkeypatch.setattr(KnowledgeEvidence, "ask", lambda *_: (None, "The knowledge graph did not answer."))
    assert fix(client, h, PEANUT_MEAL)["status"] == "check_failed"


def cook(c: TestClient, h: dict[str, str], have: list[str], **more: Any) -> dict[str, Any]:
    r = c.post("/api/v1/plate/cook", json={"have": have, "local_time": now()} | more, headers=h)
    assert r.status_code == 200, r.text
    out: dict[str, Any] = r.json()
    return out


def test_cook_shows_what_the_kitchen_is_enough_for(client: TestClient) -> None:  # noqa: F811
    h = person(client, ["peanuts"])
    foods = client.get("/api/v1/plate/kitchen", headers=h).json()["foods"]
    assert len({f["food_id"] for f in foods}) == len(foods) > 50
    everything = [f["food_id"] for f in foods]
    out = cook(client, h, everything)
    assert out["message"] is None and not out["almost"]
    names = [m["name"] for m in out["ready"]]
    assert PEANUT_MEAL not in names and PEANUT_MEAL in [m["name"] for m in out["blocked"]]
    assert all(m["reason"] for m in out["blocked"])
    assert all(c["result"] in OK for m in out["ready"] for c in m["checks"])

    koshari = next(m for m in out["ready"] if "oshari" in m["name"])
    ids = [i["food_id"] for i in koshari["items"]]
    assert "Koshari" in str([m["name"] for m in cook(client, h, ids)["ready"]])
    short = next(m for m in cook(client, h, ids[1:])["almost"] if m["name"] == koshari["name"])
    assert short["missing"] == koshari["items"][0]["name"]
    assert cook(client, h, []) | {"twin_version": 0} == {
        "twin_version": 0, "ready": [], "almost": [], "blocked": [], "message": None, "fix": None}  # fmt: skip
    lunch = cook(client, h, everything, meal_type="snack")["ready"]
    assert lunch and all("snack" in m["meal_types"] for m in lunch)


def test_cook_stops_when_the_record_is_the_problem(client: TestClient) -> None:  # noqa: F811
    h = person(client)
    r = client.put("/api/v1/profile", json={"allergies": {"declared": "unknown"}}, headers=h | key())
    assert r.status_code == 200, r.text
    everything = [f["food_id"] for f in client.get("/api/v1/plate/kitchen", headers=h).json()["foods"]]
    out = cook(client, h, everything)
    assert not out["ready"] and "allergies" in out["message"] and out["fix"] == "allergies"
    assert fix(client, h, PEANUT_MEAL)["status"] == "not_the_plate"


def test_a_medicine_question_is_never_worked_around(client: TestClient) -> None:  # noqa: F811
    h = person(client)
    add_warfarin(client, h)
    names = catalogue(client, h)
    leafy = next(n for n in names if "olokhia" in n)
    out = fix(client, h, leafy)
    assert out["status"] == "not_the_plate" and "pharmacist" in out["message"] and not out["changed_items"]
    everything = [i for f in client.get("/api/v1/plate/kitchen", headers=h).json()["foods"] for i in [f["food_id"]]]
    assert leafy in [m["name"] for m in cook(client, h, everything)["blocked"]]


def test_a_dish_keeps_the_food_it_is_named_after(client: TestClient) -> None:  # noqa: F811
    h = person(client, preferences={"dietary_rule": ["vegetarian"]})
    cod = fix(client, h, "Baked cod with potatoes and green beans")
    assert cod["status"] == "no_fix_found" and "Another meal" in cod["message"]
    fatta = fix(client, h, "Fatta with beef")
    assert fatta["status"] == "fixed" and any(c["to_grams"] == 0 for c in fatta["changes"])
