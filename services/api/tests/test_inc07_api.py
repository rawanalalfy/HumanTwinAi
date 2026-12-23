"""INC-07 acceptance tests: sharing, ending it, and the dietitian's review, with two real accounts."""

import os
import subprocess
import sys
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.helpers import PASSWORD, clear_rate_limits, key, load_reference_data, register, services_up
from tests.test_inc04_api import ask, jobs, now, person, read, save

__all__ = ["jobs"]  # the queue fixture runs the recommendation job in-process

pytestmark = pytest.mark.integration

if not services_up():
    pytest.skip("PostgreSQL/Redis not reachable (start them with docker compose)", allow_module_level=True)

API_DIR = Path(__file__).resolve().parents[1]
ALL = ["profile", "meals", "daily_records", "medications", "recommendations"]
PATH = {
    "profile": "profile", "meals": "meals", "daily_records": "daily-records", "medications": "medications",
    "recommendations": "recommendations",
}  # fmt: skip
H = dict[str, str]


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=API_DIR, check=True, env=os.environ.copy())
    load_reference_data()
    from app.main import create_app

    clear_rate_limits()
    with TestClient(create_app()) as c:
        yield c
    clear_rate_limits()


def dietitian(client: TestClient, name: str = "Dr. Mona") -> tuple[H, str]:
    clear_rate_limits()
    email = f"diet-{uuid.uuid4().hex[:10]}@example.com"
    r = client.post(
        "/api/v1/auth/register-dietitian",
        json={"name": name, "email": email, "password": PASSWORD, "license_number": "EG-1234"},
    )
    assert r.status_code == 201 and r.json()["user"]["role"] == "dietitian", r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, email


def make_code(client: TestClient, user: H, email: str, scopes: list[str]) -> str:
    r = client.post("/api/v1/sharing/invites", json={"email": email, "scopes": scopes}, headers=user | key())
    assert r.status_code == 201, r.text
    return str(r.json()["code"])


def accept(client: TestClient, who: H, code: str) -> Any:
    return client.post("/api/v1/dietitian/invites/accept", json={"code": code}, headers=who | key())


def share(client: TestClient, user: H, who: H, email: str, scopes: list[str]) -> str:
    r = accept(client, who, make_code(client, user, email, scopes))
    assert r.status_code == 201, r.text
    assert r.json()["scopes"] == scopes
    return str(r.json()["patient_id"])


def get(client: TestClient, who: H, patient: str, scope: str) -> int:
    return client.get(f"/api/v1/dietitian/patients/{patient}/{PATH[scope]}", headers=who).status_code


def review(client: TestClient, who: H, patient: str, rid: str, body: dict[str, Any], k: H | None = None) -> Any:
    return client.post(
        f"/api/v1/dietitian/patients/{patient}/recommendations/{rid}/review", json=body, headers=who | (k or key())
    )


def foods(client: TestClient, who: H) -> dict[str, str]:
    r = client.get("/api/v1/dietitian/ingredients", headers=who)
    assert r.status_code == 200, r.text
    return {i["name"]: i["food_id"] for i in r.json()}


def end_sharing(client: TestClient, user: H) -> None:
    active = client.get("/api/v1/sharing", headers=user).json()["active"]
    r = client.post(f"/api/v1/sharing/{active[0]['permission_id']}/revoke", headers=user)
    assert r.status_code == 200 and r.json()["active"] == [] and r.json()["ended"], r.text


# ---- access -----------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("shared", ALL)
def test_only_the_shared_part_can_be_read(client: TestClient, shared: str) -> None:
    user = person(client)
    who, email = dietitian(client)
    patient = share(client, user, who, email, [shared])
    assert {s: get(client, who, patient, s) for s in ALL} == {s: 200 if s == shared else 404 for s in ALL}


def test_ending_the_sharing_works_on_the_next_request(client: TestClient) -> None:
    user = person(client)
    rid = ask(client, user)["recommendation_id"]
    who, email = dietitian(client)
    patient = share(client, user, who, email, ALL)
    assert all(get(client, who, patient, s) == 200 for s in ALL)
    k = key()
    assert review(client, who, patient, rid, {"decision": "approve", "reason": "Fine"}, k).status_code == 201
    end_sharing(client, user)
    assert all(get(client, who, patient, s) == 404 for s in ALL)
    assert client.get("/api/v1/dietitian/patients", headers=who).json() == []
    assert client.get("/api/v1/dietitian/queue", headers=who).json() == []
    # not even a replay of an answer that was given before
    assert review(client, who, patient, rid, {"decision": "approve", "reason": "Fine"}, k).status_code == 404
    # the user still sees the decision that was made
    kept = read(client, user, rid)["review"]
    assert kept["decision"] == "approve" and kept["reviewer_name"] == "Dr. Mona"


def test_changing_what_is_shared_keeps_the_history(client: TestClient) -> None:
    user = person(client)
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["profile", "meals"])
    pid = client.get("/api/v1/sharing", headers=user).json()["active"][0]["permission_id"]
    r = client.put(f"/api/v1/sharing/{pid}", json={"scopes": ["meals"]}, headers=user).json()
    assert r["active"][0]["scopes"] == ["meals"] and r["ended"][0]["scopes"] == ["profile", "meals"]
    assert get(client, who, patient, "profile") == 404 and get(client, who, patient, "meals") == 200
    assert client.put(f"/api/v1/sharing/{pid}", json={"scopes": ["profile"]}, headers=user).status_code == 409


def test_a_stranger_and_another_user_get_nothing(client: TestClient) -> None:
    user, other = person(client), person(client)
    who, email = dietitian(client)
    stranger, _ = dietitian(client, "Dr. Stranger")
    patient = share(client, user, who, email, ALL)
    assert all(get(client, stranger, patient, s) == 404 for s in ALL)
    assert all(get(client, other, patient, s) == 403 for s in ALL)
    pid = client.get("/api/v1/sharing", headers=user).json()["active"][0]["permission_id"]
    assert client.post(f"/api/v1/sharing/{pid}/revoke", headers=other).status_code == 404
    assert get(client, who, patient, "meals") == 200


def test_a_code_works_once_for_one_address_and_only_while_it_is_open(client: TestClient) -> None:
    user = person(client)
    who, email = dietitian(client)
    wrong, _ = dietitian(client, "Dr. Wrong")
    code = make_code(client, user, email, ["meals"])
    assert accept(client, wrong, code).status_code == 404
    newer = make_code(client, user, email, ["profile"])
    assert accept(client, who, code).status_code == 404  # replaced
    assert accept(client, who, newer.lower().replace("-", "")).status_code == 201
    assert accept(client, who, newer).status_code == 404  # used
    cancelled = make_code(client, user, email, ["meals"])
    invite = client.get("/api/v1/sharing", headers=user).json()["invites"][0]["invite_id"]
    assert client.delete(f"/api/v1/sharing/invites/{invite}", headers=user).json()["invites"] == []
    assert accept(client, who, cancelled).status_code == 404
    expired = make_code(client, user, email, ["meals"])
    sql("UPDATE sharing_invite SET expires_at = now() - interval '1 minute' WHERE code = $1", expired)
    assert accept(client, who, expired).status_code == 404


def test_the_two_kinds_of_account_stay_apart(client: TestClient) -> None:
    user = person(client)
    who, _ = dietitian(client)
    for path in ("profile", "twin", "meals", "medications", "recommendations", "sharing", "progress", "daily-records"):
        assert client.get(f"/api/v1/{path}", headers=who).status_code == 403, path
    assert client.get("/api/v1/dietitian/patients", headers=user).status_code == 403


def test_the_shared_profile_leaves_out_the_address_and_daily_records_stay_out_of_suggestions(
    client: TestClient,
) -> None:
    user = person(client)
    body = {"records": [{"record_type": "stress", "score": 7, "at": now()}]}
    assert client.post("/api/v1/daily-records", json=body, headers=user | key()).status_code == 201
    rid = ask(client, user)["recommendation_id"]
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["profile", "recommendations"])
    profile = client.get(f"/api/v1/dietitian/patients/{patient}/profile", headers=who).json()["profile"]
    assert profile["email"] == "" and profile["location"] is None
    seen = client.get(f"/api/v1/dietitian/patients/{patient}/recommendations/{rid}", headers=who).json()
    assert seen["lifestyle"] is None and "stress" not in str(seen).lower()
    assert read(client, user, rid)["lifestyle"] is not None


# ---- review -----------------------------------------------------------------------------------------------------


def test_approve_and_reject_leave_the_suggestion_as_it_was(client: TestClient) -> None:
    user = person(client)
    first = ask(client, user)
    assert first["status"] == "RELEASED"  # released before anybody reviewed it (FR37)
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["recommendations"])
    queue = client.get("/api/v1/dietitian/queue", headers=who).json()
    assert [q["recommendation_id"] for q in queue] == [first["recommendation_id"]]
    body = {"decision": "reject", "reason": "Too much bread for you"}
    r = review(client, who, patient, first["recommendation_id"], body)
    assert r.status_code == 201 and r.json()["review"]["decision"] == "reject", r.text
    assert client.get("/api/v1/dietitian/queue", headers=who).json() == []
    after = read(client, user, first["recommendation_id"])
    assert after["review"]["reason"] == "Too much bread for you" and after["review"]["reviewer_license"] == "EG-1234"
    assert {k: v for k, v in after.items() if k != "review"} == {k: v for k, v in first.items() if k != "review"}
    again = review(client, who, patient, first["recommendation_id"], {"decision": "approve", "reason": "Changed"})
    assert (again.status_code, again.json()["code"]) == (409, "already_reviewed")
    # a rejected meal is not a candidate any more
    nxt = ask(client, user)
    assert nxt["meal"]["name"] != first["meal"]["name"]
    assert {c["meal"]: c["outcome"] for c in nxt["considered"]}[first["meal"]["name"]] == "REJECTED"


def test_a_revision_with_the_person_s_allergen_is_blocked(client: TestClient) -> None:
    user = person(client, allergies=["Sesame"])
    rec = ask(client, user)
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["recommendations"])
    known = foods(client, who)
    sesame = next(v for k, v in known.items() if "tahini" in k.lower())
    rice = next(v for k, v in known.items() if "rice" in k.lower())

    def meal(*items: tuple[str, float]) -> dict[str, Any]:
        rows = [{"food_id": f, "grams": g} for f, g in items]
        return {"decision": "revise", "reason": "Better for you", "meal": {"name": "Mona's plate", "items": rows}}

    r = review(client, who, patient, rec["recommendation_id"], meal((rice, 150), (sesame, 20)))
    assert (r.status_code, r.json()["code"]) == (409, "revision_blocked") and "Sesame" in r.json()["message"]
    assert read(client, user, rec["recommendation_id"])["review"] is None
    assert len(client.get("/api/v1/recommendations", headers=user).json()) == 1  # nothing reached the user

    ok = review(client, who, patient, rec["recommendation_id"], meal((rice, 150)))
    assert ok.status_code == 201, ok.text
    new = read(client, user, ok.json()["review"]["revised_recommendation_id"])
    assert new["status"] == "RELEASED" and new["revision_of"] == rec["recommendation_id"]
    assert new["meal"]["name"] == "Mona's plate" and new["meal"]["catalogue_meal_id"] is None
    assert {c["check_type"]: c["result"] for c in new["checks"]}["allergies"] == "PASSED" and len(new["checks"]) == 5
    original = read(client, user, rec["recommendation_id"])
    assert original["meal"] == rec["meal"] and original["review"]["decision"] == "revise"
    assert client.get("/api/v1/dietitian/queue", headers=who).json() == []  # the revision is not queued again

    # the revised meal can be eaten, and becomes outdated like any other suggestion
    eaten = client.post(
        f"/api/v1/recommendations/{new['recommendation_id']}/feedback",
        json={"answer": "followed", "at": now(), "add_to_log": True}, headers=user | key(),
    )  # fmt: skip
    assert eaten.status_code == 201, eaten.text
    save(client, user, {"allergies": {"declared": "listed", "items": ["Sesame", "Milk"]}})
    assert read(client, user, new["recommendation_id"])["status"] == "OUTDATED"


def test_a_revision_must_keep_the_person_s_dietary_rule_and_the_daily_limits(client: TestClient) -> None:
    user = person(client, preferences={"dietary_rule": ["vegetarian"]})
    rec = ask(client, user)
    assert rec["status"] == "RELEASED", rec["message"]
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["recommendations"])
    known = foods(client, who)
    chicken = next(v for k, v in known.items() if "chicken" in k.lower())
    body = {"decision": "revise", "reason": "More protein",
            "meal": {"name": "Chicken plate", "items": [{"food_id": chicken, "grams": 150}]}}  # fmt: skip
    r = review(client, who, patient, rec["recommendation_id"], body)
    assert r.status_code == 409 and "vegetarian" in r.json()["message"].lower()
    cheese = next(v for k, v in known.items() if "cheese" in k.lower())
    body["meal"] = {"name": "Cheese", "items": [{"food_id": cheese, "grams": 1500}]}
    r = review(client, who, patient, rec["recommendation_id"], body)
    assert r.status_code == 409 and "sodium" in r.json()["message"]
    body["meal"] = {"name": "Unknown", "items": [{"food_id": str(uuid.uuid4()), "grams": 100}]}
    assert review(client, who, patient, rec["recommendation_id"], body).json()["code"] == "unknown_food"


def test_a_request_without_a_meal_reaches_the_dietitian_who_can_only_propose(client: TestClient) -> None:
    user = person(client, preferences={"dietary_rule": ["vegetarian"]})
    rec = ask(client, user)
    # The same request, as it is stored when no meal passes.
    sql(
        "UPDATE recommendation SET status = 'WITHHELD', withhold_reason = 'No meal passed.' "
        "WHERE recommendation_id = $1",
        uuid.UUID(rec["recommendation_id"]),
    )
    sql(
        "UPDATE agent_result SET payload = payload - 'meal' WHERE role = 'coordinator' AND recommendation_id = $1",
        uuid.UUID(rec["recommendation_id"]),
    )
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["recommendations"])
    (row,) = client.get("/api/v1/dietitian/queue", headers=who).json()
    assert (row["status"], row["meal"], row["message"]) == ("WITHHELD", None, "No meal passed.")
    assert client.get("/api/v1/dietitian/patients", headers=who).json()[0]["waiting"] == 1

    rid = rec["recommendation_id"]
    r = review(client, who, patient, rid, {"decision": "approve", "reason": "Looks good"})
    assert (r.status_code, r.json()["code"]) == (409, "no_meal")
    known = foods(client, who)

    def propose(name: str) -> Any:
        items = [{"food_id": known[name], "grams": 150}]
        body = {"decision": "revise", "reason": "Try this", "meal": {"name": "Mona's plate", "items": items}}
        return review(client, who, patient, rid, body)

    blocked = propose("Ground beef, cooked")  # the person's own rule still decides
    assert (blocked.status_code, blocked.json()["code"]) == (409, "revision_blocked")
    ok = propose("White rice, cooked")
    assert ok.status_code == 201, ok.text
    new = read(client, user, ok.json()["review"]["revised_recommendation_id"])
    assert new["status"] == "RELEASED" and new["revision_of"] == rid and new["meal"]["name"] == "Mona's plate"
    assert read(client, user, rid)["status"] == "WITHHELD"  # the first answer stays as it was
    assert client.get("/api/v1/dietitian/queue", headers=who).json() == []


def test_a_review_needs_a_reason_and_a_retry_changes_nothing(client: TestClient) -> None:
    user = person(client)
    rid = ask(client, user)["recommendation_id"]
    who, email = dietitian(client)
    patient = share(client, user, who, email, ["recommendations"])
    assert review(client, who, patient, rid, {"decision": "approve", "reason": "   "}).status_code == 422
    assert review(client, who, patient, rid, {"decision": "revise", "reason": "No meal"}).status_code == 422
    k, body = key(), {"decision": "approve", "reason": "Good balance"}
    a, b = review(client, who, patient, rid, body, k), review(client, who, patient, rid, body, k)
    assert a.status_code == b.status_code == 201 and a.json() == b.json()


def test_the_decision_outlives_the_dietitian_s_account(client: TestClient) -> None:
    user = person(client)
    rid = ask(client, user)["recommendation_id"]
    who, email = dietitian(client, "Dr. Gone")
    patient = share(client, user, who, email, ["recommendations"])
    assert review(client, who, patient, rid, {"decision": "approve", "reason": "Good"}).status_code == 201
    sql('DELETE FROM "user" WHERE email = $1', email)
    assert read(client, user, rid)["review"]["reviewer_name"] == "Dr. Gone"
    assert client.get("/api/v1/sharing", headers=user).json()["active"] == []


def test_deleting_the_user_removes_the_sharing_and_the_reviews(client: TestClient) -> None:
    clear_rate_limits()
    account = register(client)
    user = account["headers"]
    save(client, user, {"date_of_birth": "1996-05-01", "sex": "female", "allergies": {"declared": "none"}})
    rid = ask(client, user)["recommendation_id"]
    who, email = dietitian(client)
    patient = share(client, user, who, email, ALL)
    assert review(client, who, patient, rid, {"decision": "approve", "reason": "Good"}).status_code == 201
    sql('DELETE FROM "user" WHERE email = $1', account["email"])
    assert client.get("/api/v1/dietitian/patients", headers=who).json() == []
    assert get(client, who, patient, "meals") == 404


def sql(query: str, *args: Any) -> None:
    import asyncio

    import asyncpg  # type: ignore[import-untyped]

    from app.core.config import get_settings

    async def go() -> None:
        conn = await asyncpg.connect(get_settings().database_url.replace("+asyncpg", ""))
        try:
            await conn.execute(query, *args)
        finally:
            await conn.close()

    asyncio.run(go())
