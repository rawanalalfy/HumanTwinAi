"""INC-07 rules without a database: vitamin K and warfarin (VK1)."""

import pytest

from app.safety.dri import get_dri
from app.safety.evidence import KnowledgeEvidence
from tests.test_inc04_unit import choose, evidence, meal, med, run, set_id, twin

__all__ = ["evidence"]  # the fixture

SPINACH = [("Spinach, cooked", "spinach", ())]
RICE = [("White rice", "white rice", ())]


def on(drug: str) -> dict:  # type: ignore[type-arg]
    return twin([], [med(drug, product=set_id(drug))])


def test_the_label_level_is_a_fifth_of_the_daily_value() -> None:
    level = get_dri().label_level("vitamin_k")
    assert level is not None and level.high == 24 and level.url.startswith("https://www.fda.gov/")


@pytest.mark.parametrize(
    ("amount", "result", "says"),
    [(400.0, "UNRESOLVED", "400 µg"), (24.0, "UNRESOLVED", "24 µg"), (23.9, "PASSED", "vitamin K"),
     (None, "UNRESOLVED", "not known")],
)  # fmt: skip
def test_vk1_leaves_a_meal_high_in_vitamin_k_to_a_pharmacist_when_warfarin_is_recorded(
    evidence: KnowledgeEvidence, amount: float | None, result: str, says: str
) -> None:
    c = run(meal("greens", SPINACH, vitamin_k=amount), on("warfarin"), evidence)["medicines"]
    assert c.result == result and c.rule == ("VK1" if result == "UNRESOLVED" else "R5")
    assert says in " ".join([c.text, *c.notes])
    if result == "UNRESOLVED":
        assert not c.ask and c.scope == "meal"  # nothing the user could add would settle it; another meal might pass
        assert "vitamin K in food" in c.evidence[0]["label_text"]
        assert {s["url"].split("/")[2] for s in c.sources} >= {"dailymed.nlm.nih.gov"}


def test_vk1_is_only_for_medicines_whose_label_names_vitamin_k_in_food(evidence: KnowledgeEvidence) -> None:
    """Levothyroxine's label mentions vitamin K-dependent clotting factors, which is not about food."""
    for drug in ("metformin", "levothyroxine"):
        c = run(meal("greens", SPINACH, vitamin_k=400), on(drug), evidence)["medicines"]
        assert c.rule != "VK1" and not c.notes


def test_every_warfarin_product_in_the_graph_is_covered(evidence: KnowledgeEvidence) -> None:
    rows = evidence.kg.query(
        "MATCH (d:Drug)-[:HAS_PRODUCT]->(p:Product) WHERE lower(d.name)='warfarin' RETURN p.set_id AS s"
    )
    assert len(rows) >= 10
    for r in rows:
        c = run(
            meal("greens", SPINACH, vitamin_k=400), twin([], [med("warfarin", product=r["s"])]), evidence
        )["medicines"]  # fmt: skip
        assert (c.result, c.rule) == ("UNRESOLVED", "VK1"), r["s"]


def test_the_next_meal_is_tried(evidence: KnowledgeEvidence) -> None:
    out = choose(
        on("warfarin"), evidence, [meal("a-greens", SPINACH, vitamin_k=400), meal("b-rice", RICE, vitamin_k=0.3)]
    )
    assert out.pick is not None and out.pick.slug == "b-rice"
    assert out.considered[0].excluded.outcome == "NOT_CLEARED"
