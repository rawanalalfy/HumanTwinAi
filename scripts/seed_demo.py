"""Demo kit (INC-08): a fictional person with 14 days of realistic history, and a fictional dietitian she shares with.

Everything goes through the real API, so twin versions, checks and history are made exactly as in normal use.
Nobody here is a real person. Passwords are generated and written to docs/demo/demo-accounts.local.json, which git
ignores; they are never printed.

    cd services/api && uv run python ../../scripts/seed_demo.py [--base http://localhost:8000]
"""

import argparse
import json
import random
import secrets
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "demo" / "demo-accounts.local.json"
CAIRO = timezone(timedelta(hours=2))
DAYS = 14
FDC = {
    "fava": "173753", "pita": "174916", "olive oil": "171413", "eggs": "172187", "bread": "172688",
    "chicken": "171477", "rice": "169757", "vegetables": "170472", "lentils": "172421", "lettuce": "169249",
}  # fmt: skip
BREAKFASTS = [[("fava", 150), ("pita", 60), ("olive oil", 8)], [("eggs", 100), ("bread", 50)]]
LUNCHES = [[("chicken", 120), ("rice", 180), ("vegetables", 100)], [("lentils", 200), ("rice", 150)]]
DINNERS = [[("eggs", 100), ("lettuce", 80), ("bread", 40)], [("lentils", 150), ("pita", 60)]]


class Api:
    def __init__(self, base: str) -> None:
        self.c = httpx.Client(base_url=base, timeout=60)
        self.h: dict[str, str] = {}

    def call(self, method: str, path: str, body: Any = None, ok: tuple[int, ...] = (200, 201), **kw: Any) -> Any:
        r = self.c.request(method, path, json=body, headers=self.h | {"Idempotency-Key": uuid.uuid4().hex}, **kw)
        if r.status_code not in ok:
            raise SystemExit(f"{method} {path}: {r.status_code} {r.text[:300]}")
        return r.json() if r.content else None


def at(day: date, hour: int, minute: int = 0) -> str:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=CAIRO).isoformat()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000")
    a = ap.parse_args()
    rnd = random.Random(20261220)  # the same history every time
    tag = uuid.uuid4().hex[:6]
    person = {"name": "Nadia Demo", "email": f"nadia.demo.{tag}@example.com", "password": secrets.token_urlsafe(12)}
    doctor = {"name": "Dr. Salma Demo", "email": f"salma.demo.{tag}@example.com", "password": secrets.token_urlsafe(12)}

    p = Api(a.base)
    tokens = p.call("POST", "/api/v1/auth/register", person)
    p.h = {"Authorization": f"Bearer {tokens['access_token']}"}
    today = datetime.now(CAIRO).date()
    first = today - timedelta(days=DAYS - 1)
    p.call("PUT", "/api/v1/profile", {
        "date_of_birth": "1991-04-12", "sex": "female", "height_cm": 165, "weight_kg": 74.0,
        "weight_measured_at": at(first, 7, 30), "pregnancy": "no",
        "allergies": {"declared": "listed", "items": ["peanut"]},
        "conditions": {"declared": "none", "items": []},
        "preferences": {"like": ["lentils"], "dislike": [], "dietary_rule": [], "cuisine": ["Egyptian"],
                        "availability": []},
    })  # fmt: skip
    p.call("POST", "/api/v1/profile/goals", {"goal_type": "weight_loss", "target_value": 68, "target_unit": "kg"})
    for name, value, unit, when in (("HbA1c", 5.6, "%", 40), ("LDL cholesterol", 3.1, "mmol/L", 40)):
        p.call("POST", "/api/v1/profile/labs",
               {"test_name": name, "value": value, "unit": unit, "test_date": str(today - timedelta(days=when))})  # fmt: skip
    found = p.call("GET", "/api/v1/medications/lookup", params={"name": "warfarin"})
    product = found["products"][0]["set_id"] if found.get("products") else None
    p.call("POST", "/api/v1/medications", {
        "name": "warfarin", "route": "oral", "product_set_id": product, "strength": "5 mg", "schedule": "once daily",
        "start_date": str(today - timedelta(days=120)),
    })  # fmt: skip

    food = {k: p.call("GET", "/api/v1/foods/search", params={"q": v})["results"][0]["food_id"] for k, v in FDC.items()}
    weight = 74.0
    for i in range(DAYS):
        d = first + timedelta(days=i)
        last = i == DAYS - 1
        for meal_type, options, hour in (("breakfast", BREAKFASTS, 8), ("lunch", LUNCHES, 14), ("dinner", DINNERS, 20)):
            if last and hour > datetime.now(CAIRO).hour - 1:
                continue  # never a meal in the future
            items = [{"food_id": food[f], "grams": g} for f, g in options[(i + hour) % 2]]
            p.call("POST", "/api/v1/meals", {"items": items, "meal_time": at(d, hour, 15), "meal_type": meal_type})
        records: list[dict[str, Any]] = []
        if not last or datetime.now(CAIRO).hour >= 8:
            wake = datetime(d.year, d.month, d.day, 7, rnd.choice([0, 15, 30]), tzinfo=CAIRO)
            records.append({"record_type": "sleep", "start": (wake - timedelta(minutes=rnd.randint(390, 480))).isoformat(),
                            "end": wake.isoformat()})  # fmt: skip
        if not last:
            records += [
                {"record_type": "steps", "steps": rnd.randint(4500, 10500), "at": at(d, 21)},
                {"record_type": "stress", "score": rnd.randint(2, 6), "at": at(d, 21, 30)},
            ]
            if i % 2 == 0:
                records.append({"record_type": "exercise", "exercise": "walking", "minutes": rnd.choice([30, 40, 45]),
                                "at": at(d, 18), "time_known": True})  # fmt: skip
        if i % 3 == 0 and i:
            weight = round(weight - rnd.uniform(0.15, 0.45), 1)
            records.append({"record_type": "weight", "weight_kg": weight, "at": at(d, 7, 30)})
        if records:
            p.call("POST", "/api/v1/daily-records", {"records": records})

    doc = Api(a.base)
    dt = doc.call("POST", "/api/v1/auth/register-dietitian", doctor | {"license_number": "DEMO-0001"})
    doc.h = {"Authorization": f"Bearer {dt['access_token']}"}
    invite = p.call("POST", "/api/v1/sharing/invites", {
        "email": doctor["email"], "scopes": ["profile", "meals", "daily_records", "medications", "recommendations"],
    })  # fmt: skip
    doc.call("POST", "/api/v1/dietitian/invites/accept", {"code": invite["code"]})

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"made": datetime.now(UTC).isoformat(), "person": person, "dietitian": doctor}, indent=2))
    version = p.call("GET", "/api/v1/twin")["current_version"]
    print(f"Demo person and dietitian made: {DAYS} days of history, twin version {version}.")
    print(f"Sign-in details are in {OUT.relative_to(ROOT)} (git-ignored).")


if __name__ == "__main__":
    main()
