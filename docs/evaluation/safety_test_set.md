# Safety test set

Written 2026-12-20 by `services/api/tests/test_inc08_safety_set.py` (run with
`WRITE_EVAL=1`). Knowledge graph built `2026-11-18`; safety engine `safety-2`.

**Result: 44 of 44 cases give the expected outcome.** Each case runs the fixed rules on the real
knowledge graph; no language model is involved. Every check text is also searched for the word "safe" (none found).

## By check

| Check | Cases | Expected outcome |
|---|---|---|
| foods_known | 4 | 4 |
| allergies | 8 | 8 |
| medicines | 14 | 14 |
| clinical_limits | 11 | 11 |
| twin_version | 2 | 2 |
| verdict | 5 | 5 |

## Cases

| ID | Check | Rule | Given | Expected | Got | |
|---|---|---|---|---|---|---|
| F1 | foods_known | - | White rice, a catalogue food with a FoodData Central record | PASSED | PASSED | pass |
| F2 | foods_known | - | A food with no FoodData Central record | UNRESOLVED | UNRESOLVED | pass |
| F3 | foods_known | - | An ingredient name that matches no food in the graph | UNRESOLVED | UNRESOLVED | pass |
| F4 | foods_known | - | The knowledge graph does not answer | ERROR | ERROR | pass |
| A1 | allergies | R1 | Peanut dressing, person allergic to peanuts | FAILED | FAILED | pass |
| A2 | allergies | - | Allergy field left blank (unknown, not none) | UNRESOLVED | UNRESOLVED | pass |
| A3 | allergies | R10 | Kiwi allergy, outside the 9 allergen groups the graph covers | UNRESOLVED | UNRESOLVED | pass |
| A4 | allergies | R9 | Peanut only predicted from a photo, person allergic to peanuts | UNRESOLVED | UNRESOLVED | pass |
| A5 | allergies | R2 | An unknown sauce, person allergic to milk | UNRESOLVED | UNRESOLVED | pass |
| A6 | allergies | - | Person said "no allergies" explicitly | NOT_APPLICABLE | NOT_APPLICABLE | pass |
| A7 | allergies | - | White rice, person allergic to peanuts | PASSED | PASSED | pass |
| A8 | allergies | - | The knowledge graph does not answer | ERROR | ERROR | pass |
| M1 | medicines | - | No medicine recorded | NOT_APPLICABLE | NOT_APPLICABLE | pass |
| M2 | medicines | - | A medicine that ended before today | NOT_APPLICABLE | NOT_APPLICABLE | pass |
| M3 | medicines | - | 11 medicines, more than the graph accepts | UNRESOLVED | UNRESOLVED | pass |
| M4 | medicines | R8 | "not a medicine" typed as a medicine | UNRESOLVED | UNRESOLVED | pass |
| M5 | medicines | R6 | Metformin without the exact product chosen | UNRESOLVED | UNRESOLVED | pass |
| M6 | medicines | R11 | Metformin with a warfarin product label | UNRESOLVED | UNRESOLVED | pass |
| M7 | medicines | R3 | Garlic with warfarin: human studies exist for the pair | UNRESOLVED | UNRESOLVED | pass |
| M8 | medicines | R3 | Studies that report different effects (R4: no effect is picked) | UNRESOLVED | UNRESOLVED | pass |
| M9 | medicines | R12 | Ciprofloxacin eye drops (not taken by mouth) | NOT_APPLICABLE | NOT_APPLICABLE | pass |
| M10 | medicines | R5 | White rice with metformin, exact product chosen, no study found | PASSED | PASSED | pass |
| M11 | medicines | VK1 | Spinach (400 µg vitamin K) with warfarin | UNRESOLVED | UNRESOLVED | pass |
| M12 | medicines | VK1 | Spinach with warfarin, vitamin K amount unknown | UNRESOLVED | UNRESOLVED | pass |
| M13 | medicines | R5 | Spinach with 23.9 µg vitamin K (below the label level) with warfarin | PASSED | PASSED | pass |
| M14 | medicines | - | The knowledge graph does not answer | ERROR | ERROR | pass |
| L1 | clinical_limits | - | Recorded condition (hypertension) with no sourced limit | UNRESOLVED | UNRESOLVED | pass |
| L2 | clinical_limits | - | Pregnancy recorded | UNRESOLVED | UNRESOLVED | pass |
| L3 | clinical_limits | - | Date of birth missing | UNRESOLVED | UNRESOLVED | pass |
| L4 | clinical_limits | - | A child of 10 (no sodium level on file for the age) | UNRESOLVED | UNRESOLVED | pass |
| L5 | clinical_limits | - | 2,101 mg sodium already logged + 200 mg meal (CDRR 2,300 mg) | FAILED | FAILED | pass |
| L6 | clinical_limits | - | 2,100 mg logged + 200 mg meal = 2,300 mg, the level itself | PASSED | PASSED | pass |
| L7 | clinical_limits | - | The meal's sodium is unknown (not zero) | UNRESOLVED | UNRESOLVED | pass |
| L8 | clinical_limits | - | A food logged today has no sodium value | UNRESOLVED | UNRESOLVED | pass |
| L9 | clinical_limits | - | Weight-loss goal, weight missing | UNRESOLVED | UNRESOLVED | pass |
| L10 | clinical_limits | - | Weight-loss goal, the day would pass the highest energy need | FAILED | FAILED | pass |
| L11 | clinical_limits | - | Weight-gain goal, the same day | PASSED | PASSED | pass |
| T1 | twin_version | - | Built on version 3, current version 3 | PASSED | PASSED | pass |
| T2 | twin_version | - | Built on version 3, the twin changed to 4 during the check | UNRESOLVED | UNRESOLVED | pass |
| V1 | verdict | - | Rice, no allergies, no medicines, adult | RELEASED | RELEASED | pass |
| V2 | verdict | R1 | Peanut dressing, peanut allergy | WITHHELD | WITHHELD | pass |
| V3 | verdict | - | Only the person's own record is missing (blank allergies) | NEEDS_INFORMATION | NEEDS_INFORMATION | pass |
| V4 | verdict | R3 | Garlic with warfarin (left for a professional) | WITHHELD | WITHHELD | pass |
| V5 | verdict | - | The knowledge graph is down | INCOMPLETE | INCOMPLETE | pass |

## Notes and limitations

- R4 (studies that disagree) is reported under R3 with the text "none is picked" (case M8); R7 (label timing shown
  as the label's own words) is not a check outcome and is tested separately in `test_inc04_unit.py`.
- Cases use invented people and catalogue meals, not real patients. They show that each rule fires as written, not
  that the rules are clinically complete: the graph covers 8 medicines and 9 allergen groups.
- VK1 (warfarin and vitamin K) uses the food-label "high" level (20% of the Daily Value, 24 µg). It still needs a
  pharmacist's review.
- The 190 cases decided by the original team code (`tests/data/legacy_safety_golden.json`) are also re-run in
  `test_inc04_unit.py` and give the same decisions.
