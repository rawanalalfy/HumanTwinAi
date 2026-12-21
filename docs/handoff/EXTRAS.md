# Extra features after INC-08 (21 Dec 2026)

Branch `ui-redesign`, committed locally, not pushed. Four features built on the existing rules; no new dependency.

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
  slot's limits count the meals planned before it that day. A meal is never planned twice on one day; meals of the two
  days before count as recent (variety). When the obstacle is the person's record (for example allergies unknown), the
  plan stops with `needs_information` and the fix link, like a suggestion. The plan stores the twin version, safety
  engine, ranking and graph versions (NFR11). If the twin changes while it runs, it is made again; if it changes
  afterwards, the plan shows "outdated". No language model is used.
- **Shopping list.** Only the planned grams added up, grouped by FDC category. The screen says the grams are amounts as
  eaten (some are cooked weights): no raw weights are invented. Each day also says snacks and drinks are not planned
  (three catalogue meals came to about 1,230 kcal a day for the demo account, below its reference).
- **Menu check.** A restaurant's recipe and portions are never known, so no dish is cleared for allergies (rule 6):
  the best a dish gets is "Ask the staff". A dish that names a recorded allergen, whose usual catalogue recipe contains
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

## Not done

- A menu from a photo (it would need text reading from an image: a new model or dependency).
- A PDF report (expo-print would be a new dependency); the report is shared as text.
- Not tried on a real phone yet.
