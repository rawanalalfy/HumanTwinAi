# Evaluation (Increment 8)

Every report states its denominator and its limitations. Re-run each with the command it names.

| Requirement | Report | Result | Command |
|---|---|---|---|
| Safety test set (SRS), NFR03 | [safety_test_set.md](safety_test_set.md) | 44 of 44 cases give the expected outcome; every rule and status covered | `WRITE_EVAL=1 uv run pytest tests/test_inc08_safety_set.py` |
| NFR01 response times, NFR02 timeouts | [performance.md](performance.md) | Record save p95 7 ms, meal analysis p95 10 ms (targets met). **Photo analysis p95 11.5 s, target 10 s not met** | `uv run python ../../scripts/measure_performance.py` |
| NFR12 photo model | [analyzer_full.md](analyzer_full.md), [analyzer_compare.md](analyzer_compare.md) | 1936 photos, every one counted (1 timeout); F1 0.651 | `scripts/evaluate_analyzer.py` |
| FR19, NFR11 simulation | [simulation_validation.md](simulation_validation.md) | Weight model matches R `bw` for 18 of 18 people on all 366 days. **Calibration: 0 measurements so far** | `uv run python ../../scripts/simulation_validation.py` |
| NFR10 usability | [usability_tasks.md](usability_tasks.md) | **Prepared, not run.** The team runs it with 5 or more people | - |
| NFR09 privacy and deletion | `services/api/tests/test_inc08_api.py`, app: profile button on Today → Privacy notice | Deletion removes photos, records, saved replies, jobs and dietitian access; a wrong password or storage failure deletes nothing | `uv run pytest tests/test_inc08_api.py` |
| UI accessibility | `apps/mobile/src/__tests__/polish.test.tsx` | All text colours at 4.5:1 or more (WCAG AA); every tappable area has a screen-reader role | `npm test` |
| End-to-end | [end_to_end.md](end_to_end.md) | 5 of 5 Maestro flows pass on an iPhone simulator (iOS 27.3), twice. **Android not run** | `apps/mobile/.maestro/run.sh <simulator id>` |

## The photo-model run is the final one
The 1936-photo run (2026-12-19) used the model and prompt the app still uses (`qwen3.5:9b`, prompt `v3-2026-12-18`); the
analyzer has not changed since. It was not repeated in Increment 8 because it takes hours of full load on the laptop.

## Known issues (none critical or high)
| Issue | Severity | Note |
|---|---|---|
| Photo analysis p95 above 10 s | Medium | Team to decide: keep the target (needs a faster machine or hosted model) or adjust it with the reason |
| No calibration of the weight model on real people | Medium | Needs volunteers logging weight for 4-12 weeks after a simulation |
| Usability not run; Android never tried | Medium | iOS passes (simulator flows and Rawan's iPhone); Android half of "main journey passes on Android and iOS" is open |
| VK1 (warfarin and vitamin K) not reviewed by a pharmacist | Medium | Carried from INC-07 |
| Dietitian licence and email not verified | Medium | Carried from INC-07 |
| Arabic assistant answers show check texts in English | Low | Carried from INC-07 |
