# INC-08 Handoff report: Quality, evaluation and UI/UX polish

- **Date:** 2026-12-21
- **Author:** Claude Code session for Rawan
- **Branch:** `inc-08`, cut from `inc-07` (itself not pushed). Committed on the laptop only: **not pushed, no pull request.**
  Rawan decides when to push.
- **Status:** Built and tested. The 3D twin body was tried on Rawan's iPhone (2026-12-20) and approved. The new privacy
  and deletion screens and the twin body with real data were checked live in the app's web version. The five Maestro
  flows pass on an iPhone simulator. **Usability sessions and any Android check have not been done.**

## 1. Summary
Part 1 added the 3D twin to Twin Lab: one neutral human figure for everybody, drawn on the phone, whose parts glow when the
person has records for them and open a card with only those records. Part 2 produced the evaluation evidence (safety test
set, response times, simulation validation, photo model), a privacy notice and full account deletion, an accessibility and
polish pass, Maestro flows, and a demo kit with a fictional person.

## 2. Acceptance criteria
| Criterion | Result | Evidence |
|---|---|---|
| All evaluation reports in `docs/evaluation/` with full denominators and limitations | **Partly met** | Safety, performance, photo model and simulation reports are complete ([index](../evaluation/README.md)). Usability is prepared but not run |
| No open critical or high issues; known issues listed | Met | Known issues in [docs/evaluation/README.md](../evaluation/README.md); the highest is medium |
| The main journey passes on a real Android phone and on iOS | **Half met** | iOS: 5 of 5 Maestro flows pass on an iPhone 12 Pro Max simulator, twice ([report](../evaluation/end_to_end.md)), and Rawan used the app on a real iPhone. Android: never tried |

Checks run: 696 backend tests, 113 app tests, 10 website tests; ruff, mypy, `alembic check`, TypeScript, ESLint, Prettier,
website build, iOS bundle. Before the final run, 22 storage tests failed only because the laptop had moved to another
network; with `S3_PUBLIC_ENDPOINT` updated they pass.

## 3. What was built
**3D twin (Twin Lab).** `scripts/make-body.mjs` builds the body once from smooth shapes (marching cubes, 17,676 triangles,
219 KB) and writes `src/lib/body/mesh.ts`; no model file, so no download and no licence. three.js draws it through expo-gl
at 30 frames a second, and stops drawing when another screen is open. Head = sleep and stress, stomach = today's meals
and nutrients, arms = lab results, legs = steps and exercise, the rings = weight, height and twin version; allergies and
medicines are marks beside it. A part without records is grey and says "not recorded". A row of buttons does the same as
tapping, for screen readers.

**Evaluation.**
- [Safety test set](../evaluation/safety_test_set.md): 44 cases over every rule (R1-R3, R5, R6, R8-R12, VK1), every status
  and every lifecycle outcome; 44 of 44 pass on the real knowledge graph.
- [Performance](../evaluation/performance.md): record save p95 7 ms, meal analysis p95 10 ms. Photo analysis p95 11.5 s is
  above the 10 s target (section 6). Forced timeouts and failures are listed with the tests that force them.
- [Simulation validation](../evaluation/simulation_validation.md): 18 of 18 people match R `bw` on all 366 days. No
  calibration number exists yet: no run has weights logged after it.
- Photo model: the 1936-photo run from INC-03 is the final one, because the model and prompt have not changed.

**Privacy (NFR09).** A privacy notice (Me → Privacy notice, and a link on sign-up) that only says what the code does.
`POST /api/v1/account/delete` asks for the password and the word DELETE, deletes the photos from storage first and then
every row in one transaction, including saved request replies and jobs, which have no database link to the account.
Dietitian access ends at once. If storage fails, nothing is deleted. Dietitians can delete their account the same way.

**Polish.** Text colours raised to WCAG AA (teal text 3.1:1 → 4.7:1 or more; secondary text 4.0:1 → 5.1:1; warning text
2.3:1 → 4.7:1), with a test; the brand teal stays for shapes. Grey placeholders on 11 loading screens. A short haptic on
save, on an error and on tapping the twin. Every tappable area already had a screen-reader role (39 of 39).

**End-to-end.** Five Maestro flows in `apps/mobile/.maestro/` (sign-up, meal, suggestion, twin body, deletion), run in
order by `.maestro/run.sh`. They pass on an iPhone simulator. Getting them to pass needed test ids on the five tabs and on
the sign-up link, and steps for iOS's own save-password box; no app behaviour changed.

**Demo kit.** `scripts/seed_demo.py` makes Nadia Demo (peanut allergy, warfarin, weight-loss goal, labs, 14 days of
history) and Dr. Salma Demo, who she shares with; passwords go to a git-ignored file. [10-minute demo script](../demo/DEMO_SCRIPT.md)
and [screenshots](../demo/images/).

## 4. Bugs found and fixed
- Signed out (or right after deleting an account), the app opened the last open screen, the privacy notice, instead of
  sign-in. Guarded screens now name where to go.
- A disabled button could still be pressed in tests (the test library climbed to the outer handler). The button now
  passes `disabled` to the pressable, so tests behave like the phone.
- A body test had the date fixed to 20 December and failed the next day; it now uses the real date.

## 5. New dependencies
| Package | Why |
|---|---|
| `three` 0.187, `@types/three` | Draws the 3D twin; plain three.js is enough, so no react-three-fiber |
| `expo-gl` ~58.0.4 | Gives three.js a GL context on the phone; included in Expo Go |
| `expo-haptics` ~58.0.8 | The short tap feel on save, error and twin tap; included in Expo Go |

Tools outside the repository (in `~/Downloads/digital twin environment/`, logged in its `INSTALL_LOG.md`): Xcode's iOS 27.3
simulator, Java 17 and Maestro 2.14.0 to run the end-to-end flows, Expo Go for the simulator.

## 6. Decisions for the team
1. **Photo analysis target.** p95 11.5 s on this laptop against 10 s. Keep 10 s (needs faster hardware or a hosted model)
   or adjust it with this measurement as the reason.
2. **Android.** The flows run on iOS. An Android check needs an Android phone with Expo Go, or Android Studio's emulator
   (several GB); Rawan to decide.
3. **Usability sessions.** The team runs [usability_tasks.md](../evaluation/usability_tasks.md) with at least 5 people.

## 7. Still open
Everything in section 6, plus from INC-07: VK1 needs a pharmacist's review; dietitian licence and email are not verified;
Arabic assistant answers show check texts in English; withheld suggestions do not reach the dietitian's queue.
