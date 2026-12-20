# Simulation validation

Written 2026-12-20 by `scripts/simulation_validation.py`.

## 1. Weight model against the R package `bw`

The app's weight model (Hall et al. 2011, adult body-weight dynamics) is compared day by day with the R package `bw`,
run once in Docker (`rocker/r-ver:4.5.2`) to make the fixtures in `services/api/tests/data/hall_bw/`. "Corrected" is the
package's repository version, which fixes errors reported after release; "released" is version 1.0.0. The spec asks
for 0.1 kg or less against the released version on every day for 10 or more people.

**Result: 18 of 18 people pass on all 366 days.**

| # | Person | Energy change | Days | Largest gap, corrected (kg) | Largest gap, released (kg) | Change after a year | |
|---|---|---|---|---|---|---|---|
| 1 | male, 70 kg, 30 y | -500 kcal | 366 | 0.00000 | 0.039 | -13.25 kg | pass |
| 2 | female, 62 kg, 25 y | -300 kcal | 366 | 0.00000 | 0.024 | -7.91 kg | pass |
| 3 | male, 95 kg, 45 y | -750 kcal | 366 | 0.00000 | 0.049 | -21.74 kg | pass |
| 4 | female, 80 kg, 52 y | -400 kcal | 366 | 0.00000 | 0.031 | -11.56 kg | pass |
| 5 | male, 120 kg, 38 y | -1,000 kcal | 366 | 0.00000 | 0.051 | -24.82 kg | pass |
| 6 | female, 54 kg, 19 y | +200 kcal | 366 | 0.00000 | 0.015 | +4.12 kg | pass |
| 7 | male, 75 kg, 67 y | -250 kcal | 366 | 0.00000 | 0.018 | -6.86 kg | pass |
| 8 | male, 88 kg, 41 y | +300 kcal | 366 | 0.00000 | 0.018 | +7.29 kg | pass |
| 9 | female, 66 kg, 33 y | +0 kcal | 366 | 0.00000 | 0.000 | -0.00 kg | pass |
| 10 | female, 101 kg, 58 y | -600 kcal | 366 | 0.00000 | 0.063 | -17.12 kg | pass |
| 11 | female, 59.5 kg, 22 y | +450 kcal | 366 | 0.00000 | 0.034 | +10.61 kg | pass |
| 12 | male, 83 kg, 29 y | +500 kcal | 366 | 0.00000 | 0.037 | +10.36 kg | pass |
| 13 | female, 72 kg, 74 y | -200 kcal | 366 | 0.00000 | 0.017 | -5.77 kg | pass |
| 14 | male, 110 kg, 49 y | -150 kcal | 366 | 0.00000 | 0.024 | -4.22 kg | pass |
| 15 | male, 70 kg, 30 y | -200 kcal, intake set to 2380 kcal | 366 | 0.00000 | 0.016 | -14.23 kg | pass |
| 16 | female, 62 kg, 25 y | +0 kcal, intake set to 1990 kcal | 366 | 0.00001 | 0.000 | -5.92 kg | pass |
| 17 | male, 95 kg, 45 y | +250 kcal, intake set to 3050 kcal | 366 | 0.00001 | 0.015 | +22.48 kg | pass |
| 18 | female, 101 kg, 58 y | -300 kcal, intake set to 2560 kcal | 366 | 0.00000 | 0.017 | +2.04 kg | pass |

## 2. Calibration against logged weights (FR19)

Each finished weight run is compared with the weights its person logged afterwards, within the run's 12 weeks.
Weight runs in the database: 1; finished (not refused): 0.

**No run has a weight logged after it yet, so no calibration error can be given (0 measurements).**

## 3. Glycemic load

The glycemic load is a calculation (index x available carbohydrate / 100) on published index values; it is checked by
hand in `services/api/tests/test_simulation_models.py` (`test_glycemic_load_by_hand`,
`test_unknown_gi_stays_unknown_and_is_never_zero`). It has no forecast to calibrate.

## Limitations

- Matching `bw` shows the code computes the published model correctly. It does not show the model is right for a
  particular person: the model was built from adults in controlled studies, and the app refuses under 18, pregnancy,
  breastfeeding and missing measurements.
- The calibration needs real people logging weight for several weeks after a simulation. The database here holds only
  the developer's and test accounts, so the number above is not evidence of accuracy. The usability sessions are too
  short to provide it; a follow-up with volunteers over 4 to 12 weeks would.
- The fixtures were run once; R and `bw` are not part of the app or of CI.
