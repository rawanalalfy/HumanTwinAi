"""INC-08 acceptance tests: account and data deletion (NFR09) with real storage, database and two accounts."""

import asyncio
import os
import subprocess
import sys
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.helpers import PASSWORD, clear_rate_limits, key, load_reference_data, register, services_up
from tests.test_inc03_api import FakeAnalyzer, Queue, jpeg, start
from tests.test_inc07_api import dietitian, get, share

pytestmark = pytest.mark.integration

if not services_up():
    pytest.skip("PostgreSQL/Redis not reachable (start them with docker compose)", allow_module_level=True)

API_DIR = Path(__file__).resolve().parents[1]
DELETE = "/api/v1/account/delete"


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=API_DIR, check=True, env=os.environ.copy())
    load_reference_data()
    from app.main import create_app

    clear_rate_limits()
    with TestClient(create_app()) as c:
        yield c
    clear_rate_limits()


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.analyzer import job
    from app.jobs import queue as rq
    from app.meals import photo

    model, q = FakeAnalyzer(), Queue()
    monkeypatch.setattr(job, "ANALYZER_FACTORY", lambda: model)
    monkeypatch.setattr(photo, "get_analyzer", lambda: model)
    monkeypatch.setattr(rq, "enqueue", q.enqueue)
    monkeypatch.setattr(rq, "get_queue", q.get_queue)
    monkeypatch.setattr(rq, "fetch", lambda job_id: None)


def rows(user_id: str) -> dict[str, int]:
    """Rows still holding this account, in every table that has a user_id, plus its audit events."""
    import asyncpg  # type: ignore[import-untyped]

    from app.core.config import get_settings

    async def go() -> dict[str, int]:
        conn = await asyncpg.connect(get_settings().database_url.replace("postgresql+asyncpg", "postgresql"))
        try:
            tables = [
                r["table_name"]
                for r in await conn.fetch(
                    "SELECT table_name FROM information_schema.columns WHERE table_schema='public' "
                    "AND column_name='user_id' AND table_name <> 'alembic_version'"
                )
            ]
            out = {t: await conn.fetchval(f'SELECT count(*) FROM "{t}" WHERE user_id = $1', uuid.UUID(user_id))
                   for t in tables}  # fmt: skip
            out["audit_event"] = await conn.fetchval(
                "SELECT count(*) FROM audit_event WHERE actor = $1 OR target = $2", user_id, f"user:{user_id}"
            )
            return out
        finally:
            await conn.close()

    return asyncio.run(go())


def full_account(client: TestClient) -> dict[str, Any]:
    clear_rate_limits()
    me = register(client, "Deleted Person")
    h = me["headers"]
    profile = {"date_of_birth": "1990-01-01", "sex": "female", "height_cm": 160, "weight_kg": 60,
               "allergies": {"declared": "listed", "items": ["peanut"]}}  # fmt: skip
    assert client.put("/api/v1/profile", json=profile, headers=h | key()).status_code == 200
    rec = {"records": [{"record_type": "stress", "score": 3, "at": datetime.now(UTC).isoformat()}]}
    assert client.post("/api/v1/daily-records", json=rec, headers=h | key()).status_code == 201
    draft = start(client, me, jpeg())
    me["photo_url"] = client.get(f"/api/v1/photo-meals/{draft['draft_id']}", headers=h).json()["photo_url"]
    assert httpx.get(me["photo_url"], timeout=5).status_code == 200
    return me


def test_deleting_an_account_removes_photos_records_and_dietitian_access(client: TestClient, fake: None) -> None:
    me = full_account(client)
    h, uid = me["headers"], me["user"]["user_id"]
    doc, doc_email = dietitian(client)
    patient = share(client, h, doc, doc_email, ["profile", "daily_records"])
    assert get(client, doc, patient, "profile") == 200
    before = rows(uid)
    assert before["daily_record"] and before["meal"] and before["idempotency_key"] and before["sharing_permission"]

    r = client.post(DELETE, json={"password": PASSWORD, "confirm": "DELETE"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json() | {"policy_version": "x"} == {
        "deleted": True, "photos_deleted": 1, "dietitian_access_ended": 1, "policy_version": "x",
    }  # fmt: skip

    assert httpx.get(me["photo_url"], timeout=5).status_code == 404  # the photo itself is gone from storage
    assert {t: n for t, n in rows(uid).items() if n} == {}  # nothing in any table, saved replies and jobs included
    assert client.get("/api/v1/profile", headers=h).status_code == 401  # the session ended with the account
    assert get(client, doc, patient, "profile") == 404 and get(client, doc, patient, "daily_records") == 404
    patients = client.get("/api/v1/dietitian/patients", headers=doc).json()
    assert all(p["patient_id"] != patient for p in patients)
    clear_rate_limits()
    login = client.post("/api/v1/auth/login", json={"email": me["email"], "password": PASSWORD})
    assert login.status_code == 401
    again = client.post("/api/v1/auth/register", json={"name": "New", "email": me["email"], "password": PASSWORD})
    assert again.status_code == 201 and again.json()["user"]["user_id"] != uid  # the address is free again


def test_a_wrong_password_or_no_confirmation_deletes_nothing(client: TestClient, fake: None) -> None:
    me = full_account(client)
    h, uid = me["headers"], me["user"]["user_id"]
    before = rows(uid)
    wrong = client.post(DELETE, json={"password": "not the password", "confirm": "DELETE"}, headers=h)
    assert wrong.status_code == 401 and wrong.json()["field"] == "password"
    unconfirmed = client.post(DELETE, json={"password": PASSWORD, "confirm": "yes"}, headers=h)
    assert unconfirmed.status_code == 400 and unconfirmed.json()["field"] == "confirm"
    assert client.post(DELETE, json={"password": PASSWORD, "confirm": "DELETE"}).status_code == 401  # signed out
    after = rows(uid)
    assert {k: v for k, v in after.items() if k != "audit_event"} == {
        k: v for k, v in before.items() if k != "audit_event"
    }
    assert httpx.get(me["photo_url"], timeout=5).status_code == 200


def test_storage_down_deletes_nothing_so_no_photo_is_left_without_its_owner(
    client: TestClient, fake: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.media.storage import StorageService

    me = full_account(client)
    h, uid = me["headers"], me["user"]["user_id"]

    def down(self: Any, key: str) -> None:
        raise ConnectionError("storage down")

    monkeypatch.setattr(StorageService, "delete", down)
    r = client.post(DELETE, json={"password": PASSWORD, "confirm": "DELETE"}, headers=h)
    assert r.status_code == 503 and "nothing was deleted" in r.json()["message"]
    assert rows(uid)["meal"] and client.get("/api/v1/profile", headers=h).status_code == 200
    monkeypatch.undo()
    assert client.post(DELETE, json={"password": PASSWORD, "confirm": "DELETE"}, headers=h).status_code == 200


def test_a_dietitian_can_delete_their_account_and_its_access_ends(client: TestClient, fake: None) -> None:
    me = full_account(client)
    doc, doc_email = dietitian(client)
    share(client, me["headers"], doc, doc_email, ["profile"])
    r = client.post(DELETE, json={"password": PASSWORD, "confirm": "DELETE"}, headers=doc)
    assert r.status_code == 200 and r.json()["photos_deleted"] == 0
    assert client.get("/api/v1/dietitian/patients", headers=doc).status_code == 401
    assert client.get("/api/v1/sharing", headers=me["headers"]).json()["active"] == []
