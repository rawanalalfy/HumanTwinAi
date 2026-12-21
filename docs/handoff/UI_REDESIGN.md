# UI redesign (between INC-08 and INC-09)

Branch `ui-redesign`, from `inc-08`. Asked for after INC-08: the app looked plain, had too much text, things were hard
to find and numbers were not visual. Chosen style: the hologram look carried across the app.

## What changed
- **Theme:** dark "Hologram" palette in `src/theme/tokens.ts` (deep teal-black, glowing teal, outlined cards). Every
  text colour is 4.5:1 or more on every surface; shapes 3:1 (`polish.test.tsx`). Dark keyboard, light status bar,
  dark launch screen.
- **Tabs:** Today · Log · **Twin** (raised round button) · What if · Progress.
  Suggestions open from the "Next meal" card on Today; account, privacy and sharing open from the profile button at the
  top left of Today (`/me`). The top right is left free because Expo Go puts its own tools button there.
- **Today:** quick actions (Photo, Add meal, Ask); nutrient rings for energy, protein, fibre and sodium drawn only
  against the Dietary Reference Intakes the server returns with their source (no reference: "no reference"; nothing
  logged: "not logged"; partial totals: "at least"; over an upper limit: apricot); the next meal with each check and its
  result, never an overall verdict; sleep, steps and weight tiles ("not recorded" when missing).
- **Twin tab:** the existing hologram body, a "questions answered" meter over the seven questions the server reports as
  unknown until answered (each missing one opens its form), and a tile for every part of the twin. Unknown parts are
  dashed.
- **What if tab:** the former Twin Lab without the body. On a result, the same hologram twice, "Now" and "After N weeks":
  light rises from the feet, half the figure per kilogram of estimated difference, with the range as a soft glow. The
  shape never changes (the model estimates kilograms, not a body). The kilograms and range are written beside it, with
  the model name and its valid population.
- **Twin time machine** (`app/twin/history.tsx`, opened from the Twin tab): a slider, previous / next and play
  through every twin version. The hologram lights brightly the parts that version changed (stomach: meals, arms: lab
  results, head: sleep and stress, legs: steps and exercise, whole body: profile, allergies, medicines, goals;
  `lib/body/timeline.ts`) and dims the rest; the version's changes and record links are listed below. Screen readers
  move it with swipe up and down.
- What if: a Compare button that cannot be pressed yet is grey, with a hint naming the meal still to choose (on the
  phone it had looked pressable, so the comparison seemed not to work).
- Doubled titles removed on Connection and Create account.

## Checks
- App: Prettier, TypeScript, ESLint clean; Jest 124 of 124 (10 new in `redesign.test.tsx`, one in `lab.test.tsx`).
- iOS simulator (iPhone 12 Pro Max, iOS 27.3): the five Maestro flows, updated for the new tabs, pass in one run
  (`apps/mobile/.maestro/run.sh`). Android not run.
- Backend not touched.

## Dependencies
None added. Rings use `react-native-svg` and the holograms use `three` and `expo-gl`, all already in the app.
