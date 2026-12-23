"""The graph links an allergen only to its source food (cow milk), not to what is made from it (feta). An ingredient
without a link passes the allergy check silently, so every ingredient of this kind must name its source in `contains`.
This list is written by hand and does not use the graph's own links."""

import re

import pytest

from app.catalogue.files import read_meals

RULES = {
    "Milk": r"cheese|yogurt|labneh|milk\b|butter\b|ghee|parmesan|mozzarella|ricotta|feta|cream|pancake",
    "Egg": r"\beggs?\b|omelette|pancake|mayonnaise",
    "Wheat": r"bread|pita|toast|pasta|macaroni|bulgur|couscous|semolina|vermicelli|pancake|tortilla|flour",
    "Fish": r"tuna|salmon|tilapia|mullet|sardine|\bcod\b|mackerel|anchov|\bfish\b",
    "Crustacean shellfish": r"shrimp|crab|lobster|prawn",
    "Sesame": r"tahini|sesame|hummus|halawa",
    "Peanut": r"peanut",
    "Soybean": r"tofu|soy",
    "Tree nuts": r"almond|walnut|cashew|pistachio|hazelnut|pecan|macadamia|pine nut",
}
# The graph's only foods with an allergen link (HAS_ALLERGEN), by the names the catalogue uses for them.
LINKED = {
    "Milk": {"milk"}, "Egg": {"egg"}, "Wheat": {"wheat"}, "Fish": {"fish"}, "Crustacean shellfish": {"shrimp"},
    "Sesame": {"sesame", "tahini"}, "Peanut": {"peanut"}, "Soybean": {"soybean"}, "Tree nuts": {"almond", "walnut"},
}  # fmt: skip
NOT_THE_FOOD = re.compile(r"peanut butter", re.I)  # has no milk

ENTRIES, _ = read_meals()


@pytest.mark.parametrize("entry", ENTRIES, ids=lambda e: e.id)
def test_every_allergen_source_is_declared(entry) -> None:  # type: ignore[no-untyped-def]
    for i in entry.ingredients:
        for allergen, words in RULES.items():
            name = NOT_THE_FOOD.sub("peanut", i.name) if allergen == "Milk" else i.name
            if re.search(words, name, re.I):
                assert LINKED[allergen] & {i.kg, *i.contains}, f"{entry.id}: '{i.name}' does not lead to {allergen}"


def test_the_names_above_are_the_graphs_allergen_foods() -> None:
    from app.kg.bridge import get_kg

    kg = get_kg()
    if not kg.ok:
        pytest.skip("knowledge graph files not present")
    rows = kg.query("MATCH (a)-[:HAS_ALLERGEN]->(b) RETURN a.id AS food, b.name AS allergen")
    for allergen, names in LINKED.items():
        foods = {r["food"] for r in rows if r["allergen"] == allergen}
        assert all(kg.resolve_food(n)["entity"]["id"] in foods for n in names), allergen


def test_there_are_enough_different_meals_for_a_week() -> None:
    for meal_type in ("breakfast", "lunch", "dinner", "snack"):
        assert sum(meal_type in e.meal_types and not e.fixture for e in ENTRIES) >= 14, meal_type
