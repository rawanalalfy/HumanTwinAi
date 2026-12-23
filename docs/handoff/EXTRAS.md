# Extra features after INC-08 (21 Dec 2026)

Branch `ui-redesign`, pushed to the `rawanalalfy` fork on 23 Dec 2026 as a backup; no pull request yet. Four features built on the existing rules; no new dependency.

## What was added

| Feature | Where in the app | Server |
|---|---|---|
| Week meal plan + shopping list | Today → Tools → Week plan (`app/plan.tsx`) | `POST/GET /api/v1/plans`, RQ job `app.planner.job.run_plan`, table `meal_plan` (migration `b7d2e4f19a03`) |
| Menu check | Today → Tools → Menu check (`app/menu.tsx`) | `POST /api/v1/assistant/menu-check` (nothing stored) |
| Vitamin K steadiness | Today → Tools → Vitamin K (`app/vitamin-k.tsx`) | `GET /api/v1/progress/vitamin-k` |
| Weekly report for a dietitian | Today → Tools → Weekly report (`app/report.tsx`) | none: built from `/progress`, `/twin/versions`, `/profile`, `/medications`; shared with the phone's own share sheet |

## How the product rules are kept

- **Week plan.** Every slot (day and meal type) runs the same coordinator as one suggestion: dietary rules, dietitian
  rejections, allergies, medicines, clinical limits, ranking. Nothing is relaxed. Each planned day starts empty, and a
  slot's limits count the meals planned before it that day. A meal is never planned twice on one day. When the obstacle is the person's record (for example allergies unknown), the
  plan stops with `needs_information` and the fix link, like a suggestion. The plan stores the twin version, safety
  engine, ranking and graph versions (NFR11). If the twin changes while it runs, it is made again; if it changes
  afterwards, the plan shows "outdated". No language model is used.
- **Shopping list.** Only the planned grams added up, grouped by FDC category. The screen says the grams are amounts as
  eaten (some are cooked weights): no raw weights are invented. Each day also says snacks and drinks are not planned
  (three catalogue meals came to about 1,230 kcal a day for the demo account, below its reference).
- **Menu check.** A restaurant's recipe and portions are never known, so no dish is cleared for a recorded
  allergy (rule 6): with recorded allergies the best a dish gets is "Ask the staff". With none recorded (the person said
  "none") a dish can get "No conflict found", which is not a promise. A dish that names a recorded allergen, whose usual catalogue recipe contains
  one or breaks a dietary rule, or that the graph links to a recorded medicine is a conflict. No nutrition limit is
  applied (portion unknown). One check of each kind per dish: the worst result, with its reasons.
- **Vitamin K.** Shown only when a recorded medicine's label says vitamin K in food may affect it (the same graph query
  as rule VK1). The label sentence is quoted with its DailyMed link. Daily vitamin K comes from FDC values of logged
  foods; a day with no meals is unknown, an incomplete day is "at least". "High" for one meal is the food-label level
  already used by VK1, stated as not a limit. No target, no advice, no medicine change (NFR04).
- **Weekly report.** Only server numbers, unknown written as unknown, references with their source, "not a diagnosis".
  Nothing is sent until the person chooses where to share.

## Tests

- Backend: `tests/test_extras_api.py` (7: plan checks and shopping sums, allergen never planned, stop on unknown
  allergies, retry and dates, vitamin K only with a label and unknown days, menu conflicts and limits). Full suite:
  703 passed, 1 skipped (report writer).
- App: `src/__tests__/extras.test.tsx` (10). Full suite 139 passed; prettier, typecheck, lint clean.
- Maestro: the five flows pass. Flow 01 now taps iOS's "Save Password?" box twice, because on a slow first run the box
  came after the first tap.
- Simulator, demo account: a 7-day plan (21 of 21 meals planned, about 2 s), shopping list, a 5-dish menu (1 conflict,
  4 ask the staff), the vitamin K page for warfarin, the weekly report.

## Today's meals (added after)

Under the rings, inside the "Eaten today" card, one row each for Breakfast, Lunch, Dinner and Snack
(`components/todayMeals.tsx`). A row lists the meals logged under it (time, first foods, energy); an empty row says
"Not logged yet", never 0 kcal. Meals with no type appear under "Other" only when there are some. Each row's "+" opens
Add meal with that type already chosen (`/meals/add?meal_type=lunch`). Nothing that was there before changed.

## Gaps closed on 23 Dec 2026

- **Catalogue: 39 → 90 meals** (51 new: 21 breakfasts, 21 lunches/dinners, 9 snacks). Grams are drafts, `reviewed: false`.
  The graph links allergens to 14 source foods only, so a food made from one (feta, bread, cod) must name its source in
  `contains`, or the allergy check would pass it silently. `tests/test_catalogue_allergens.py` checks every meal against
  a hand-written word list. Cashew, pistachio and hazelnut are left out: the graph has no allergen link for them.
- **Week plan** (`week-plan-2`): meals not yet in the plan are tried first. On the demo account: 8 different meals in 21
  slots before, 21 after; about 1,290 kcal a day before, 1,475 after. More meals alone changed nothing. The days are
  still below the energy reference: only 19 of 90 meals reach a quarter of it. A rule preferring filling meals was
  measured (+37 kcal a day, uneven days) and not kept. Portions are a question for the dietitian.
- **Withheld requests** of the last 14 days are in the dietitian's queue with the reason and the checks. The dietitian
  can only propose a meal (approve and reject are refused), and it must pass every check. The sharing screen now says that
  these requests are part of "Suggestions". A failed "another option" is not listed: the first meal still stands.
- **Arabic**: the assistant's check explanations are in Arabic for an Arabic question (`app/assistant/arabic.py`, fixed
  wording, no language model). An explanation is translated whole or left in English. The wording needs a native check.
  Rule texts, check names and the rest of the app stay in English.
- Checked: backend 802 passed, 1 skipped; app 142; portal 11; five Maestro flows; week plan and an Arabic question looked
  at in the simulator. The portal's new screens were tested by component and API tests, not looked at in a browser.
- New dependencies: none.

## Five additions, 23 Dec 2026

Only added to; no existing screen lost anything. New: two tiles under Tools ("Cook now", "My week"), a "See why, as a
picture" fold on suggestions, a "Fix my plate" link beside meals a check kept out, a microphone in the assistant.

- **Fix my plate** (`app/recommend/plate.py`, `POST /plate/fix`, `/fix`). Tries less of an ingredient (3/4, 1/2, 1/4, none),
  a smaller portion (3/4, 1/2), then two ingredients; fewest ingredients touched first, then fewest grams. Totals are
  recalculated and every check and dietary rule runs again on each. The steps and the limits (at least half the plate
  and two foods stay) are product choices, not nutrition advice. It never:
  - works around a **medicine** check. A first version offered "three quarters of the tomato" to someone on warfarin, to
    get under 24 µg of vitamin K. That question belongs to a pharmacist, so it now stops and says so;
  - leaves out the food a dish is named after (cod in "Baked cod with potatoes");
  - swaps foods: no source on file says what can replace what.
- **Cook with what I have** (`GET /plate/kitchen`, `POST /plate/cook`, `/cook`). Ready now, one ingredient away (grouped by
  what to get), and not offered because of a check. Foods are shown by shopping name, so eggs are one entry.
  "Remember these foods" adds to "Foods I can get easily" and never removes.
- **Why, as a picture** (`components/whyMap.tsx`). Your record, the food, the check, its source; tap a step. The person's
  record is shown only while the twin is still on the version that was checked.
- **My week** (`/story`, `lib/story.ts`). Cards over the hologram, moved by hand only. "Closest to your references" compares
  complete days only. Cards without data are left out. The report for the dietitian is unchanged.
- **Log by talking**. The button opens the keyboard and explains the phone's own dictation key; the app receives words, not
  sound. The app does not record. Own recording would need expo-audio and an outside speech service.
- Fixed on the way: the keyboard covered the assistant's message box.
- Both plate endpoints read and answer; nothing is stored, like the menu check. The answer names its twin version.
- Checked: backend 811 passed, 1 skipped; app 155; portal 11; five Maestro flows; each screen looked at in the simulator.
- Known: the simulator draws the hologram in software and falls behind, so its light can be late or stop there (the time
  machine too). Speech was not tried: the sentence was typed. Both need a real phone. The demo person takes warfarin, so
  Fix my plate finds no fix for them; show it with a person who has an allergy and no medicine.
- New dependencies: none.

## Not done

- A menu from a photo (it would need text reading from an image: a new model or dependency).
- A PDF report (expo-print would be a new dependency); the report is shared as text.
- Not tried on a real phone yet.
