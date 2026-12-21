# HumanTwin AI: 10-minute demo script

For the doctors and the dean. One presenter on the phone (screen mirrored), one on the laptop for the dietitian website.
Everyone in the demo is fictional.

## Before the demo (15 minutes earlier)
1. Start Docker Desktop, then in the repository: `docker compose up -d`.
2. Make the demo people: `cd services/api && uv run python ../../scripts/seed_demo.py`.
   Their sign-in details are in `docs/demo/demo-accounts.local.json` (git-ignored, never on a slide).
3. Start the app: `npm run mobile -- --go --lan`, open it in Expo Go on the iPhone, sign in as
   **Nadia Demo**.
4. Start the website: `npm run portal`, open `http://localhost:5174`, sign in as **Dr. Salma Demo**.
5. Ask for one lunch suggestion as Nadia, so the dietitian's queue has something in it.
6. Keep `docs/demo/images/` open as a fallback if the network fails.

Nadia: 35, 165 cm, started at 74 kg two weeks ago, goal weight loss, **peanut allergy**, takes **warfarin**,
HbA1c 5.6 % and LDL 3.1 mmol/L entered by hand, 14 days of meals, sleep, steps, stress and weight.

## The script

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00 | Title slide | - | "HumanTwin keeps a versioned digital twin of a person and checks every meal against it with fixed rules. It never says a meal is 'safe'; it shows which checks passed, on which version, with sources." |
| 0:45 | Today | Scroll the day | "Everything here was entered by Nadia or read from her phone. A missing value is shown as unknown, never as zero." |
| 1:30 | Twin tab (middle button) | Turn the body, tap the stomach, then the head | "This is her twin. The figure is the same for everybody; it never changes shape with data and never shows a diagnosis. Teal means she has records for that part. Tapping shows only her own numbers: today's meals and nutrients from FoodData Central, sleep and stress." |
| 2:30 | Log, Add a meal | Search "lentils", add 200 g, preview, save | "Nutrients come from FoodData Central records, not from a model. Saving makes a new twin version, so earlier results stay traceable." |
| 3:30 | Suggest | What should I eat? | "Four checks run: foods known, allergies, medicines, daily limits. Here they all passed for this meal." Open the medicines check: "It says what the knowledge graph covers and that this is not proof there is no interaction." |
| 4:30 | Suggest, considered meals | Show the blocked meal | "A peanut meal was blocked by rule R1 before ranking, with its source. A predicted ingredient from a photo can never clear an allergy." |
| 5:15 | Assistant | Type "can I eat spinach?" | "Same fixed checks. Spinach has a lot of vitamin K and Nadia takes warfarin, so rule VK1 leaves it to a pharmacist. It is also only a name, not a catalogue dish, so its ingredients cannot clear her allergy (R2). Then ask about lentils: nothing in her record is against them. No language model decides any of this." |
| 6:15 | What if tab | Pick koshari, then a lentil soup; run; show the two holograms | "The weight model is Hall's adult model, checked day by day against the R package for 18 people. It shows the model, the population it was tested on, its assumptions and a range. It refuses under 18 and in pregnancy." |
| 7:30 | Laptop, dietitian website | Open Nadia, the queue, approve with a reason | "Nadia chose what to share. The dietitian sees only those parts, read-only. A changed meal goes through every check again." |
| 8:30 | Phone, Suggest | Show the dietitian's note | "The original suggestion and the decision both stay visible." |
| 9:00 | Me | Privacy notice, Delete my account (do not press) | "She can read how her data is kept and delete everything, photos and dietitian access included, at once." |
| 9:30 | Evaluation slide | - | "44 of 44 safety cases; record save p95 7 ms; photo analysis p95 11.5 s, above our 10 s target, and we say so; weight model 18 of 18 against R." |

## Things never to say
- "Safe", "healthy for you", "this will happen": the app shows checks and estimates, not verdicts.
- That the knowledge graph covers all medicines (it covers 8) or all allergens (9 groups).
- That the weight model is calibrated on real users: there is no such data yet.

## If something fails
- Server down: show `docs/demo/images/`, then the evaluation reports in `docs/evaluation/`.
- Suggestion takes long: it runs in a worker with a 60 s limit; a timeout ends as Incomplete with Try again, which is itself
  a requirement worth showing.
