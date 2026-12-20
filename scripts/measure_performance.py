# ruff: noqa: E501, S603, S607 - report tables are long lines; sysctl is a fixed system command
"""NFR01 response times against a running API, written to docs/evaluation/performance.md.

Makes a fictional account ("Perf Test") and times, with fresh idempotency keys:
  - a normal record save (stress score), POST /api/v1/daily-records
  - meal analysis from typed foods: preview (nutrients only) and save, POST /api/v1/meals/preview and /meals
  - a repeated submission with the same key (NFR01, NFR14: must return the first result and add nothing)
Photo analysis times come from the photo-model evaluation (docs/evaluation/analyzer_full.md), not re-run here.

    cd services/api && uv run python ../../scripts/measure_performance.py [--base http://localhost:8000] [--n 100]
"""

import argparse
import platform
import statistics
import subprocess
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "evaluation" / "performance.md"
FOODS = {"169757": 150, "172421": 120, "170472": 80}  # rice, lentils, mixed vegetables (FDC ids)


def p(values: list[float], q: float) -> float:
    s = sorted(values)
    return s[min(len(s) - 1, max(0, round(q * len(s) + 0.5) - 1))]  # nearest-rank percentile


def timed(fn: Any) -> tuple[float, httpx.Response]:
    t = time.perf_counter()
    r = fn()
    return time.perf_counter() - t, r


def machine() -> str:
    try:
        chip = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True, text=True).stdout
        mem = int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True).stdout) / 2**30
        return f"{chip.strip()}, {mem:.0f} GB memory, macOS {platform.mac_ver()[0]}"
    except Exception:
        return platform.platform()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000")
    ap.add_argument("--n", type=int, default=100)
    a = ap.parse_args()
    c = httpx.Client(base_url=a.base, timeout=30)
    email = f"perf-{uuid.uuid4().hex[:10]}@example.com"
    r = c.post("/api/v1/auth/register", json={"name": "Perf Test", "email": email, "password": uuid.uuid4().hex})
    r.raise_for_status()
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    ids = {}
    for fdc, grams in FOODS.items():
        hit = c.get("/api/v1/foods/search", params={"q": fdc}, headers=h).json()["results"][0]
        ids[hit["food_id"]] = grams
    items = [{"food_id": f, "grams": g} for f, g in ids.items()]

    rows: list[tuple[str, list[float], int, float]] = []
    start = datetime.now(UTC) - timedelta(days=14)

    def record(i: int) -> httpx.Response:
        at = (start + timedelta(minutes=i)).isoformat()
        body = {"records": [{"record_type": "stress", "score": i % 10, "at": at}]}
        return c.post("/api/v1/daily-records", json=body, headers=h | {"Idempotency-Key": uuid.uuid4().hex})

    def meal(i: int) -> httpx.Response:
        at = (start + timedelta(hours=3 * i)).isoformat()  # apart, so the duplicate-meal guard does not ask
        body = {"items": items, "meal_time": at, "meal_type": "snack"}
        return c.post("/api/v1/meals", json=body, headers=h | {"Idempotency-Key": uuid.uuid4().hex})

    def preview(_i: int) -> httpx.Response:
        return c.post("/api/v1/meals/preview", json={"items": items}, headers=h)

    for name, fn, target in (
        ("Normal record save (one stress score)", record, 2.0),
        ("Meal analysis, preview (3 typed foods, nutrients from FDC)", preview, 10.0),
        ("Meal save with analysis (3 typed foods, new twin version)", meal, 10.0),
    ):
        fn(-1)  # one warm-up request, not counted
        times, failures = [], 0
        for i in range(a.n):
            t, r = timed(lambda i=i, fn=fn: fn(i))  # type: ignore[misc]
            if r.status_code >= 400:
                failures += 1
            times.append(t)
        rows.append((name, times, failures, target))

    k = {"Idempotency-Key": uuid.uuid4().hex}
    at = start - timedelta(days=1)
    body = {"records": [{"record_type": "stress", "score": 4, "at": at.isoformat()}]}
    window = {"start": str((at - timedelta(days=1)).date()), "end": str((at + timedelta(days=1)).date())}

    def count() -> int:
        got = c.get("/api/v1/daily-records", params=window, headers=h)
        got.raise_for_status()
        return len(got.json())

    before = count()
    first = c.post("/api/v1/daily-records", json=body, headers=h | k)
    again = c.post("/api/v1/daily-records", json=body, headers=h | k)
    after = count()
    same = first.status_code == 201 and first.json() == again.json() and after == before + 1

    table = "\n".join(
        f"| {n} | {len(t)} | {f} | {1000 * statistics.median(t):.0f} ms | {1000 * p(t, 0.95):.0f} ms | "
        f"{1000 * max(t):.0f} ms | {target:.0f} s | {'met' if p(t, 0.95) <= target and not f else '**not met**'} |"
        for n, t, f, target in rows
    )
    OUT.write_text(f"""# Performance (NFR01, NFR02)

Measured {datetime.now(UTC).strftime("%Y-%m-%d %H:%M")} UTC by `scripts/measure_performance.py`.

**Hardware:** {machine()}. API, worker, PostgreSQL, Redis and MinIO in Docker on the same laptop.
**Network:** the client runs on the same laptop (loopback), so phone Wi-Fi time is not included.
**Workload:** one fictional account, requests one after another (no concurrency), {a.n} timed requests per row after
one warm-up request. Percentiles are nearest-rank. A failed request counts in the denominator and as "not met".

## NFR01 response times

| Request | Requests | Failed | p50 | p95 | Slowest | Target (p95) | |
|---|---|---|---|---|---|---|---|
{table}
| Photo analysis, local model `qwen3.5:9b` (from the photo-model evaluation, 1936 photos) | 1936 | 1 timeout | 6.8 s | 11.5 s | 30 s (time limit) | 10 s | **not met** |

**Repeated submission:** the same record sent twice with the same idempotency key returned
{"the same answer and added one record, not two" if same else "**a different answer or a second record**"}.

### Photo analysis does not meet the 10 s target

The photo model runs on this laptop's own processor and graphics (no paid model). Its p95 over 1936 photos was 11.5 s;
the slowest source (Egyptian dishes) had a p95 of 16.0 s. Every photo still finished inside the 30 s time limit except
one, which ended as a timeout and was counted as all its foods missed. The SRS says the targets are "confirmed or
adjusted after baseline prototype measurements". Two honest options: keep 10 s and accept that this laptop does not
meet it (a faster machine or a hosted model would), or adjust the target to 15 s for this prototype with this reason.
The team should decide; this report does not change the target.

## NFR02 forced timeouts and failures

Each of these is forced in an automated test that runs in CI:

| What is forced | Test | Visible result | Input kept | Retry |
|---|---|---|---|---|
| Photo model slower than 30 s | `test_inc03_api.py::test_model_timeout_ends_unresolved_and_manual_entry_still_works` | UNRESOLVED, "took too long" | photo and draft kept | manual entry or analyse again |
| Photo job lost by the worker | `test_inc03_api.py::test_lost_job_becomes_a_timeout` | UNRESOLVED (timeout) | draft kept | analyse again |
| Recommendation over 60 s and a dead queue | `test_inc04_api.py::test_a_timeout_and_a_dead_queue_end_incomplete_with_a_retry` | INCOMPLETE | request kept | Retry button |
| Knowledge graph switched off | `test_inc04_api.py::test_knowledge_graph_off_is_incomplete_never_passed` | INCOMPLETE, never PASSED | request kept | Retry |
| Simulation failure | `test_inc06_api.py::test_retry_runs_once_and_failures_are_plain` | "failed" with a plain message | inputs kept | retry runs once |
| Network failure on the phone | `apps/mobile/src/__tests__/inc08.test.tsx` (keeps what was typed) | error text on the form | typed values stay | submit again |

## Limitations

- One laptop, one user, loopback network: the numbers are a lower bound for a phone on mobile data.
- Food analysis by photo depends on the local model; times change with the laptop's temperature and other programs.
- Recommendation runs were not timed here: they run in the worker with the 60 s limit and are covered by the tests above.
""")
    print(OUT.read_text())


if __name__ == "__main__":
    main()
