"""Simulation validation report (INC-08, FR19, NFR11, NFR12): docs/evaluation/simulation_validation.md.

1. The weight model against the R package `bw`: the 18 fixture people, every one of 366 days.
2. Calibration: every finished weight run in the database against the weights its person logged afterwards
   (mean absolute error of the middle line, and how many measurements fell inside the range).

    cd services/api && set -a && . ../../.env && set +a && uv run python ../../scripts/simulation_validation.py
"""

import asyncio
import csv
import sys
from collections import defaultdict
from datetime import UTC, date, datetime, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from sqlalchemy import select  # noqa: E402

from app.db.models.system import SimulationRun, SimulationScenario  # noqa: E402
from app.db.session import session_factory  # noqa: E402
from app.simulation.hall_adult import simulate  # noqa: E402
from app.simulation.router import _measurements  # noqa: E402
from app.simulation.weight_effect import against_measurements  # noqa: E402

DATA = ROOT / "services" / "api" / "tests" / "data" / "hall_bw"
OUT = ROOT / "docs" / "evaluation" / "simulation_validation.md"


def fixtures() -> tuple[list[str], int]:
    people = list(csv.DictReader((DATA / "people.csv").open(newline="")))
    ref: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in csv.DictReader((DATA / "trajectories.csv").open(newline="")):
        ref[r["id"]].append(r)
    rows, failures = [], 0
    for p in people:
        line = simulate(
            weight_kg=float(p["bw"]), height_m=float(p["ht"]), age=float(p["age"]), sex=p["sex"],
            pal=float(p["PAL"]), change_kcal=float(p["dEI"]), change_sodium_mg=float(p["dNA"]),
            carb_share=float(p["pcarb"]), intake_kcal=float(p["EI"]) if p["EI"] else None, days=365,
        )  # fmt: skip
        r = ref[p["id"]]
        corrected = max(abs(d.weight - float(x["weight"])) for d, x in zip(line, r, strict=True))
        released = max(abs(d.weight - float(x["weight_released"])) for d, x in zip(line, r, strict=True))
        final = line[-1].weight - float(p["bw"])
        ok = corrected <= 0.0001 and released <= 0.1
        failures += not ok
        rows.append(
            f"| {p['id']} | {p['sex']}, {float(p['bw']):g} kg, {float(p['age']):g} y | {float(p['dEI']):+,.0f} kcal"
            f"{', intake set to ' + p['EI'] + ' kcal' if p['EI'] else ''} | "
            f"{len(line)} | {corrected:.5f} | {released:.3f} | {final:+.2f} kg | {'pass' if ok else '**FAIL**'} |"
        )
    return rows, failures


async def calibration() -> tuple[int, int, list[tuple[int, float, int]]]:
    async with session_factory()() as db:
        q = (
            select(SimulationRun, SimulationScenario)
            .join(SimulationScenario, SimulationScenario.scenario_id == SimulationRun.scenario_id)
            .where(SimulationRun.kind == "weight_trajectory")
        )
        runs = (await db.execute(q)).all()
        done, fits = 0, []
        for run, sc in runs:
            o = run.outputs or {}
            if o.get("status") != "done":
                continue
            done += 1
            start = date.fromisoformat(sc.request["local_date"])
            seen = await _measurements(db, sc.user_id, start, datetime.combine(start, time.min, UTC))
            if seen:
                fit = against_measurements(o["current"], [(m.day, m.kg) for m in seen])
                if fit["count"]:
                    fits.append((fit["count"], float(fit["mean_absolute_error_kg"]), fit["inside_band"]))
        return len(runs), done, fits


def main() -> None:
    rows, failures = fixtures()
    total, done, fits = asyncio.run(calibration())
    if fits:
        n = sum(c for c, _, _ in fits)
        mae = sum(c * e for c, e, _ in fits) / n
        inside = sum(i for _, _, i in fits)
        cal = (
            f"{len(fits)} runs had weights logged afterwards: {n} measurements, mean absolute error "
            f"**{mae:.2f} kg**, {inside} of {n} inside the range."
        )
    else:
        cal = "**No run has a weight logged after it yet, so no calibration error can be given (0 measurements).**"
    OUT.write_text(f"""# Simulation validation

Written {datetime.now(UTC).strftime("%Y-%m-%d")} by `scripts/simulation_validation.py`.

## 1. Weight model against the R package `bw`

The app's weight model (Hall et al. 2011, adult body-weight dynamics) is compared day by day with the R package `bw`,
run once in Docker (`rocker/r-ver:4.5.2`) to make the fixtures in `services/api/tests/data/hall_bw/`. "Corrected" is the
package's repository version, which fixes errors reported after release; "released" is version 1.0.0. The spec asks
for 0.1 kg or less against the released version on every day for 10 or more people.

**Result: {len(rows) - failures} of {len(rows)} people pass on all 366 days.**

| # | Person | Energy change | Days | Largest gap, corrected (kg) | Largest gap, released (kg) | Change after a year | |
|---|---|---|---|---|---|---|---|
{chr(10).join(rows)}

## 2. Calibration against logged weights (FR19)

Each finished weight run is compared with the weights its person logged afterwards, within the run's 12 weeks.
Weight runs in the database: {total}; finished (not refused): {done}.

{cal}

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
""")
    print(OUT.read_text())
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
