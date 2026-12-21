# End-to-end tests (Maestro), INC-08

**Run on 2026-12-21:** iPhone 12 Pro Max simulator, iOS 27.3, Expo Go 58.0.9, app served by the Mac, Docker server.
Maestro 2.14.0 with Java 17 (Temurin 17.0.21). Command: `apps/mobile/.maestro/run.sh <simulator id>`.

| Flow | What it does | Result (2 full runs) |
|---|---|---|
| 01 Sign-up | Signs out if needed, opens the privacy notice from sign-up, makes a new fictional account, skips set-up, sees an empty Today | 2 of 2 passed |
| 02 Meal | Adds 100 g of cooked white rice from its FoodData Central record, saves it, sees the new twin version and "1 meal" on Today | 2 of 2 passed |
| 03 Suggestion | Asks for a meal with allergies never answered: the app says "Blank means unknown, not none" and the word "safe" never appears | 2 of 2 passed |
| 04 Twin body | Opens the Twin tab, taps the stomach ("1 meal logged today") and the legs ("Steps: not recorded this week", "Not recorded") | 2 of 2 passed |
| 05 Delete | Deletes the account with the password and the word DELETE and lands on sign-in | 2 of 2 passed |

The two full runs took about 2 minutes each. Both test accounts they made were deleted by flow 05. Six more were left by
earlier runs that stopped part-way while the flows were being fixed; they were deleted afterwards through the same delete
request.

## What the first runs found (all in the flows, none in the app)
- iOS reads a tab as "Me, tab, 5 of 5", and the "Today" card on the Log screen has the same word as the Today tab: each tab
  now has a test id (`tab-index`, `tab-log`, ...).
- iPhones have no back key; text below the fold must be scrolled to; the keyboard covered the Save button.
- iOS's Passwords app offers to save the password after sign-up and after deletion. Its box belongs to iOS, so Maestro
  cannot read it; the flows tap where "Not Now" sits.

## Limitations
- One iPhone simulator, one iOS version. **Android was not run** (no emulator or phone on this Mac).
- A simulator, not a real phone: no camera, so the photo journey is not in the flows; Rawan used it on a real iPhone.
- The flows run inside Expo Go, not a store build.
