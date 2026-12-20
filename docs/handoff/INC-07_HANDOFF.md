# INC-07 Handoff report: Sharing with a dietitian, the dietitian website and the assistant

- **Date:** 2026-12-20
- **Author:** Claude Code session for Rawan
- **Branch:** `inc-07`, cut from `inc-06` (PR 9, not merged yet). Committed on the laptop only: **not pushed, no pull
  request.** Rawan decides when to push.
- **Status:** Built and tested. The dietitian website was tried live against the Docker server (sign-up, code, queue,
  blocked revision, accepted revision). The phone screens pass their tests and the app bundles, but **nobody has used them
  on the iPhone yet.**

## 1. Summary
A person can share chosen parts of their record with a dietitian. The app makes a one-time code for the dietitian's email
address; no email is sent. The dietitian signs in on a new website, reads what was shared (read-only), and approves,
changes or rejects suggested meals with a reason. A changed meal goes through every safety check again and is blocked if
one fails. The person sees both their original suggestion and the decision. Ending the sharing works on the next request.

The app also has an assistant: one message in English or Egyptian Arabic, one answer. It proposes records and meals for the
person to confirm, answers "Can I eat X?" with the same fixed checks as suggestions, opens a suggestion for "What should I
eat?", refuses medicine advice, and answers possible emergencies first. It never says "safe".

Before all this, a safety gap from INC-04 was closed: warfarin and vitamin K (rule VK1, section 5).

## 2. Acceptance criteria
| Criterion | Result | Evidence |
|---|---|---|
| Unshared records are inaccessible; ending the sharing works on the next request (two accounts) | Met | `test_only_the_shared_part_can_be_read` (each of 5 parts), `test_ending_the_sharing_works_on_the_next_request`, `test_a_stranger_and_another_user_get_nothing` |
| A revised meal with the user's allergen is blocked by the safety gate | Met | `test_a_revision_with_the_person_s_allergen_is_blocked`; seen live: tahini for a sesame allergy was refused with the reason |
| The original suggestion and the decision both stay visible to authorised users | Met | Same test, plus `test_approve_and_reject_leave_the_suggestion_as_it_was` and `test_the_decision_outlives_the_dietitian_s_account` |
| The assistant never says "safe" | Met | Every assistant test checks the answer for "safe" and its Arabic words; a model answer that says it is dropped (`test_a_model_answer_with_a_number_or_a_promise_is_dropped`) |
| Quick-add saves weight, sleep, activity and meals in English and Arabic | Met | `test_records_are_proposed_and_saved_only_through_the_ordinary_service` (6 phrases), `test_a_meal_becomes_a_form_with_the_grams_that_were_said` (6 phrases) |

Checks run: 647 backend tests, 97 app tests, 10 website tests; ruff, mypy, `alembic check`, TypeScript, ESLint, Prettier,
website build. The migration was run up, down and up.

## 3. What was built
**Sharing (server, `app/sharing/`).** Parts that can be shared: profile, meals, daily records, medicines, suggestions.
Nothing is ticked at first. The code has 10 characters, works once, only for the named email address, for 7 days; a new
code replaces the old one. Changing the parts ends the old permission and starts a new one, so the history shows who saw
what and when. Every dietitian request checks the active permission and writes an audit row. Never shared: photos, email
address, location. A suggestion's lifestyle notes are hidden unless daily records are shared.

**Reviews.** One per suggestion, with a reason, the reviewer's name, licence number and time. A changed meal is checked
against the person's current twin and today's meals; if any check is not passed it is not stored and the dietitian sees why
(409 `revision_blocked`). A rejected meal is left out of later suggestions. The review never delays a suggestion (FR37).

**Assistant (`app/assistant/chat.py`, `urgent.py`, `foods.py`, `general.py`).** Order of rules: possible emergency
(throat swelling, cannot breathe, chest pain, fainting, overdose, self-harm; English and Arabic) → medicine changes
(refused) → "what did I eat today" → food questions → suggestions → records and meals. A food question shows each check
with its result and the twin version. A food the app does not know is not guessed. A medicine named in the question is
checked for that question only and not saved. With `LLM_ENABLED`, only general questions go to the model, as the question
text alone; an answer with a number, a dose or "safe" is dropped, and a kept answer is marked as not checked.

**App screens.** Me → "Share with a dietitian" (code, parts, change, end, history), Me and Today → "Assistant", the
dietitian's decision on each suggestion, and a meal form that opens with the foods the assistant found. A dietitian account
cannot sign in to the app.

**Website (`apps/portal`, Vite + React + TypeScript).** Sign-in and sign-up, people who share, read-only records by part,
review queue, review form. Tokens are kept in `sessionStorage`, so they end with the tab. Same colours and fonts as the app;
the fonts are served by the site, not by Google. `npm run portal` starts it on port 5174.

## 4. Choices to know about
- **No email is sent.** The person passes the code on. The app does not check the dietitian's licence or email address; both
  screens say so.
- **A changed meal has no catalogue entry,** so Twin Lab cannot simulate it (the button is hidden) and its recipe is the
  dietitian's list.
- **A single food in a question is checked as 100 g,** and the answer says that salt and calories were not compared.
- **A food known only by its name** (in the knowledge graph, without an ingredient list) is never cleared for allergies.
- **Check texts are in English** in Arabic answers; the assistant's own sentences are in Arabic.

## 5. Warfarin and vitamin K (rule VK1)
INC-04 let a warfarin user get molokhia or salata baladi without a word. All 10 warfarin labels in the knowledge graph say
vitamin K in food can change its effect. Now, when a recorded medicine's label says so, a meal with 24 µg of vitamin K or
more, or an unknown amount, is **UNRESOLVED** and not released; another meal is tried. 24 µg is 20% of the FDA Daily Value
(120 µg), the FDA's "high" level on a food label (21 CFR 101.54, FDA Daily Value page; `data/science/food_label_levels.csv`).

**This is a food-label level, not a clinical limit.** Usual advice is to keep vitamin K steady, not to avoid it. A
pharmacist should look at this rule before it is used with real people. Safety engine version is now `safety-2`.

## 6. Data model and API
- New table `sharing_invite`. `dietitian.user_id` (one account each), `sharing_permission.scopes` with one active
  permission per pair, `professional_review` keeps `reviewer_name`, `reviewer_license` and `revised_recommendation_id` and
  survives the dietitian's account being removed. Migration `20261220_6fabefcb7af6`. Going down deletes reviews whose
  dietitian was removed, because the old schema cannot hold them.
- `/api/v1/sharing` (5 routes), `/api/v1/dietitian` (12 routes), `POST /api/v1/auth/register-dietitian`,
  `POST /api/v1/assistant/chat`. Personal routes now refuse dietitian accounts (403).
- **New dependencies (website only, all development tools except React):** `react`, `react-dom` (same version as the app),
  `vite` and `@vitejs/plugin-react` (build), `vitest`, `jsdom`, `@testing-library/react` and `user-event` (tests),
  `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks` (lint, required by CLAUDE.md). The spec names
  Vite + React + TS. No router or data library: the site has five pages. **Server and app:** none.
- CI: a new `portal` job (types, lint, format, tests, build).

## 7. Known issues and limitations
- **Not tried on the iPhone.** The phone screens are tested and the app bundles, but please try sharing and the assistant on
  the phone.
- **VK1 needs a pharmacist's review** (section 5).
- **Licence and email address are not verified.**
- **The review queue counts only released, unreviewed suggestions.** Feedback on a changed meal does not affect ranking.
- **The assistant reads exact names only.** "pizza" or a misspelt food is not recognised; the answer says so and offers
  the search. Two foods with one Arabic name (عيش, بيض) take the first record; the person checks it in the form.
- **Some check texts speak to the person** ("your recorded Sesame allergy") also on the website, and the allergy text
  says "the catalogue's ingredient list" for a changed meal too.
- **Arabic check texts are not translated** (section 4).
- Unchanged from before: 39 catalogue meals not reviewed by a dietitian, photo reading slower than its target, phone health
  import never run on a phone, PR 9 (INC-06) not merged.

## 8. Fixed on the way
On the website, protein, carbohydrate, fat and sodium showed as "unknown" because the page used the wrong nutrient names;
found while trying it live and fixed. An INC-04 test that wrote a review straight into the database was replaced by the
real review test.

## 9. How to run and test it
```bash
docker compose up -d --build
cd services/api && uv run alembic upgrade head && uv run pytest
cd apps/mobile && npx jest
cd apps/portal && npm test && npm run dev
```
