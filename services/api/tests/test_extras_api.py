"""Extra features after INC-08: week meal plan with shopping list, vitamin K steadiness, menu check."""

import os
import subprocess
import sys
import threading
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import clear_rate_limits, key, load_reference_data, services_up

pytestmark = pytest.mark.integration

if not services_up():
    pytest.skip("PostgreSQL/Redis not reachable (start them with docker compose)", allow_module_level=True)

from tests.test_inc06_api import PEANUT_MEAL, log_meal, person  # noqa: E402

API_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=API_DIR, check=True, env=os.environ.copy())
    load_reference_data()
    from app.main import create_app

    clear_rate_limits()
    with TestClient(create_app()) as c:
        yield c
    clear_rate_limits()


PARSLEY = "170416"  # FDC SR Legacy "Parsley, fresh": 1,640 µg vitamin K per 100 g
RICE = "169757"


class Queue:
    def enqueue(self, func_path: str, job_id: str, timeout_s: int, **kwargs: Any) -> None:
        from app.planner import job

        assert func_path == "app.planner.job.run_plan"
        t = threading.Thread(target=job.run_plan, kwargs=kwargs)
        t.start()
        t.join()


@pytest.fixture(autouse=True)
def jobs(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    from app.jobs import queue

    monkeypatch.setattr(queue, "enqueue", Queue().enqueue)
    clear_rate_limits()
    yield


def now() -> str:
    return datetime.now(UTC).isoformat()


def make_plan(client: TestClient, h: dict[str, str], k: dict[str, str] | None = None, **body: Any) -> Any:
    r = client.post("/api/v1/plans", json={"local_time": now(), "days": 3} | body, headers=h | (k or key()))
    assert r.status_code == 202, r.text
    return r.json()


def add_warfarin(client: TestClient, h: dict[str, str]) -> None:
    found = client.get("/api/v1/medications/lookup", params={"name": "warfarin"}, headers=h).json()
    body = {"name": "warfarin", "product_set_id": found["products"][0]["set_id"]}
    r = client.post("/api/v1/medications", json=body, headers=h | key())
    assert r.status_code == 201, r.text


# ---- week plan -------------------------------------------------------------------------------------------------------


def test_week_plan_checks_every_meal_and_adds_up_the_shopping(client: TestClient) -> None:
    h = person(client)
    plan = make_plan(client, h)
    assert plan["status"] == "done", plan["message"]
    assert plan["start_date"] == (date.today() + timedelta(days=1)).isoformat()
    assert len(plan["days"]) == 3 and plan["twin_version"] == plan["current_twin_version"] and not plan["outdated"]
    assert plan["engine"]["language_model"] is None and plan["engine"]["safety_engine"]
    grams: dict[str, float] = {}
    for d in plan["days"]:
        assert [s["meal_type"] for s in d["slots"]] == ["breakfast", "lunch", "dinner"]
        names = [s["meal"]["name"] for s in d["slots"] if s["meal"]]
        assert len(names) == len(set(names))  # never the same meal twice on one day
        for s in d["slots"]:
            if s["meal"] is None:
                assert s["status"] != "RELEASED" and s["message"]
                continue
            assert s["status"] == "RELEASED"
            assert {c["check_type"] for c in s["checks"]} >= {"allergies", "medicines", "clinical_limits"}
            assert all(c["result"] in ("PASSED", "NOT_APPLICABLE") for c in s["checks"])
            for i in s["meal"]["items"]:
                grams[i["food_id"]] = grams.get(i["food_id"], 0) + i["grams"]
    assert {r["food_id"]: r["grams"] for r in plan["shopping"]} == pytest.approx(grams)
    assert " safe" not in str(plan).casefold()

    again = client.get(f"/api/v1/plans/{plan['plan_id']}", headers=h).json()
    assert again["days"] == plan["days"]
    r = client.put("/api/v1/profile", json={"weight_kg": 63}, headers=h | key())
    assert r.status_code == 200, r.text
    latest = client.get("/api/v1/plans", headers=h).json()[0]
    assert latest["plan_id"] == plan["plan_id"] and latest["outdated"]  # the twin changed after the plan


def test_week_plan_never_plans_a_recorded_allergen(client: TestClient) -> None:
    h = person(client, ["peanuts"])
    plan = make_plan(client, h, days=7)
    assert plan["status"] == "done", plan["message"]
    planned = [s["meal"]["name"] for d in plan["days"] for s in d["slots"] if s["meal"]]
    assert planned and PEANUT_MEAL not in planned


def test_a_whole_week_repeats_no_meal(client: TestClient) -> None:
    plan = make_plan(client, person(client), days=7)
    meals = [s["meal"] for d in plan["days"] for s in d["slots"]]
    assert len(meals) == 21 and all(meals)
    assert len({m["catalogue_meal_id"] for m in meals}) == 21
    assert all(
        c["result"] in ("PASSED", "NOT_APPLICABLE") for d in plan["days"] for s in d["slots"] for c in s["checks"]
    )


def test_week_plan_stops_when_allergies_are_unknown(client: TestClient) -> None:
    h = person(client)
    r = client.put("/api/v1/profile", json={"allergies": {"declared": "unknown"}}, headers=h | key())
    assert r.status_code == 200, r.text
    plan = make_plan(client, h)
    assert (plan["status"], plan["fix"]) == ("needs_information", "allergies")
    assert plan["days"] == [] and plan["shopping"] == []


def test_week_plan_retry_and_dates(client: TestClient) -> None:
    h = person(client)
    k = key()
    first = make_plan(client, h, k, days=1)
    assert make_plan(client, h, k, days=1)["plan_id"] == first["plan_id"]
    past = (date.today() - timedelta(days=2)).isoformat()
    r = client.post("/api/v1/plans", json={"local_time": now(), "start_date": past}, headers=h | key())
    assert r.status_code == 422
    other = person(client)
    assert client.get(f"/api/v1/plans/{first['plan_id']}", headers=other).status_code == 404


# ---- vitamin K -------------------------------------------------------------------------------------------------------


def test_vitamin_k_tracker_only_for_a_medicine_whose_label_names_it(client: TestClient) -> None:
    h = person(client)
    out = client.get("/api/v1/progress/vitamin-k", params={"local_time": now()}, headers=h).json()
    assert out["applies"] is False and out["reason"] and out["days"] == []

    add_warfarin(client, h)
    log_meal(client, h, PARSLEY, 40)
    log_meal(client, h, RICE, 200)
    out = client.get("/api/v1/progress/vitamin-k", params={"local_time": now()}, headers=h).json()
    assert out["applies"] is True and out["labels"], out["reason"]
    assert all("vitamin k" in x["text"].casefold() and x["source_url"].startswith("http") for x in out["labels"])
    assert len(out["days"]) == 14 and out["level"]["high"] > 0
    today, empty = out["days"][-1], out["days"][0]
    assert empty["value"] is None and empty["meals"] == []  # no meal: unknown, not zero
    assert today["value"] == pytest.approx(656.0, abs=1)  # 40 g parsley x 16.4 µg/g; the rice adds what FDC gives
    parsley = max(today["meals"], key=lambda m: m["value"] or 0)
    assert parsley["high"] and parsley["top_food"].startswith("Parsley")
    text = str(out).casefold()
    assert " safe" not in text and "dose" not in text


# ---- menu check ------------------------------------------------------------------------------------------------------


def test_menu_check_marks_conflicts_and_never_clears_a_dish(client: TestClient) -> None:
    h = person(client, ["peanuts"])
    menu = f"1. {PEANUT_MEAL} ... 120 EGP\n- Koshari  85\n\nzzqx qwerty\nMolokhia with chicken\n"
    r = client.post("/api/v1/assistant/menu-check", json={"text": menu, "local_time": now()}, headers=h)
    assert r.status_code == 200, r.text
    out = r.json()
    lines = {x["text"]: x for x in out["lines"]}
    assert set(lines) == {PEANUT_MEAL, "Koshari", "zzqx qwerty", "Molokhia with chicken"}
    assert lines[PEANUT_MEAL]["outcome"] == "conflict" and lines[PEANUT_MEAL]["from_catalogue"]
    assert lines["Koshari"]["outcome"] == "ask"  # the restaurant's recipe is not known: allergies stay unresolved
    assert any(c["check_type"] == "allergies" and c["result"] == "UNRESOLVED" for c in lines["Koshari"]["checks"])
    assert lines["zzqx qwerty"]["outcome"] == "not_recognised"
    for line in out["lines"]:
        kinds = [c["check_type"] for c in line["checks"]]
        assert len(kinds) == len(set(kinds))  # one check of each kind per dish
    assert out["twin_version"] >= 1 and "staff" in out["note"]
    assert " safe" not in str(out).casefold()


def test_menu_check_limits(client: TestClient) -> None:
    h = person(client)
    r = client.post("/api/v1/assistant/menu-check", json={"text": "12.50\n", "local_time": now()}, headers=h)
    assert r.status_code == 422
    many = "\n".join(f"Koshari {n}" for n in range(40))
    r = client.post("/api/v1/assistant/menu-check", json={"text": many, "local_time": now()}, headers=h)
    assert r.status_code == 422
