# Performance (NFR01, NFR02)

Measured 2026-12-20 21:02 UTC by `scripts/measure_performance.py`.

**Hardware:** Apple M5, 16 GB memory, macOS 26.6. API, worker, PostgreSQL, Redis and MinIO in Docker on the same laptop.
**Network:** the client runs on the same laptop (loopback), so phone Wi-Fi time is not included.
**Workload:** one fictional account, requests one after another (no concurrency), 100 timed requests per row after
one warm-up request. Percentiles are nearest-rank. A failed request counts in the denominator and as "not met".

## NFR01 response times

| Request | Requests | Failed | p50 | p95 | Slowest | Target (p95) | |
|---|---|---|---|---|---|---|---|
| Normal record save (one stress score) | 100 | 0 | 5 ms | 6 ms | 34 ms | 2 s | met |
| Meal analysis, preview (3 typed foods, nutrients from FDC) | 100 | 0 | 2 ms | 2 ms | 3 ms | 10 s | met |
| Meal save with analysis (3 typed foods, new twin version) | 100 | 0 | 9 ms | 10 ms | 36 ms | 10 s | met |
| Photo analysis, local model `qwen3.5:9b` (from the photo-model evaluation, 1936 photos) | 1936 | 1 timeout | 6.8 s | 11.5 s | 30 s (time limit) | 10 s | **not met** |

**Repeated submission:** the same record sent twice with the same idempotency key returned
the same answer and added one record, not two.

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
