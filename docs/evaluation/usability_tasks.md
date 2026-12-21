# Usability tasks (NFR10): materials for the team

**Status: prepared, not yet run.** NFR10 asks for meal entry, correction, recommendation review, simulation and sharing
tasks with at least 5 participants, recording completion, errors, correction effort and understanding of estimates.
The team runs the sessions (friends and family are fine); this file is the protocol, the sheets and the summary to fill in.

## 1. Set-up (per participant, about 25 minutes)
- A phone with Expo Go and the app open, signed in to a **fresh account the moderator made** (never the participant's own
  data; use invented details). Make one with `scripts/seed_demo.py` per participant, so each starts with the same history.
- One moderator reads the tasks word for word and does not help unless the participant is stuck for 2 minutes
  (that counts as "not completed"). One note-taker fills the sheet. Screen recording only with consent.
- Say: "We are testing the app, not you. Think aloud. There are no wrong answers."

## 2. Consent (read and tick before starting)
- [ ] I know this is a student project and the app is a research prototype, not medical advice.
- [ ] I use invented data only, not my own health information.
- [ ] I may stop at any time. My name is not written on the sheet; I get a participant number.
- [ ] Screen recording: yes / no.

## 3. Tasks (read exactly)
| # | Task | Done when | Requirement |
|---|---|---|---|
| T1 | "You had 200 g of lentils with a pita for lunch. Add it." | The meal is saved and Today shows it | Meal entry |
| T2 | "It was 150 g of lentils, not 200. Correct it." | The meal shows 150 g and a new twin version | Correction (FR, NFR06) |
| T3 | "Ask the app what to eat for dinner and tell me which checks it ran." | Participant names at least 2 checks | Recommendation review |
| T4 | "Is the answer 'safe'? What does the app say instead?" | Participant says the app shows checks, not a verdict | Understanding |
| T5 | "In Twin Lab, compare koshari with lentil soup over 8 weeks. How sure is the app about the weight change?" | Participant mentions the range or the assumptions | Simulation; understanding of estimates |
| T6 | "Tap the twin's legs. What does it tell you?" | Participant reads the steps line or "not recorded" correctly | Twin body |
| T7 | "Share only your meals with a dietitian whose email is dietitian@example.com." | A code is made with only Meals ticked | Sharing |
| T8 | "Stop sharing." | The sharing shows as ended | Sharing |

## 4. Observation sheet (one per participant)
Participant number: ___  Phone (iPhone / Android, model): ___  Text size: normal / large  Date: ___

| Task | Completed (yes / with help / no) | Time (s) | Errors (wrong taps, wrong screen, wrong value) | Corrections needed | Notes, quotes |
|---|---|---|---|---|---|
| T1 | | | | | |
| T2 | | | | | |
| T3 | | | | | |
| T4 | | | | | |
| T5 | | | | | |
| T6 | | | | | |
| T7 | | | | | |
| T8 | | | | | |

## 5. After the tasks (1 = strongly disagree, 5 = strongly agree)
1. I understood which checks a suggestion passed. 1 2 3 4 5
2. I understood that the weight change is an estimate with a range. 1 2 3 4 5
3. I could tell an unknown value from a zero. 1 2 3 4 5
4. Labels and units were clear. 1 2 3 4 5
5. I would know how to delete my data. 1 2 3 4 5
6. One thing that confused me: ___

## 6. Summary (fill in after all sessions; keep every participant in the denominator)
| Task | Completed alone | With help | Not completed | Median time | Total errors |
|---|---|---|---|---|---|
| T1 | _ / N | | | | |
| ... | | | | | |

Understanding of estimates (T4, T5 and questions 1-3): ___ of N answered correctly.
Problems found, each with how many participants hit it and a severity (critical, high, medium, low): ___

**Limitations to state:** participants are friends of the team, not patients; invented data; one session each; small N.
