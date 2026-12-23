/** Fix my plate and Cook with what I have: data hooks and small rules. The server runs every check. */
import type { Cook, CookMeal, FixPlate, KitchenFood } from '@humantwin/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';

import { api, unwrap } from './api';
import { localIso } from './meals';

type Item = FixPlate['items'][number];

export function useFixPlate(mealId: string | undefined) {
  return useQuery({
    queryKey: ['plate', 'fix', mealId] as const,
    enabled: Boolean(mealId),
    gcTime: 0, // always for the twin and the meals of this moment
    staleTime: 0,
    queryFn: async () =>
      unwrap(
        await api.POST('/api/v1/plate/fix', {
          body: { catalogue_meal_id: mealId!, local_time: localIso(new Date()) },
        }),
      ),
  });
}

export function useKitchen() {
  return useQuery({
    queryKey: ['plate', 'kitchen'] as const,
    queryFn: async () => unwrap(await api.GET('/api/v1/plate/kitchen')),
  });
}

export function useCook() {
  return useMutation({
    mutationFn: async (have: string[]) =>
      unwrap(await api.POST('/api/v1/plate/cook', { body: { have, local_time: localIso(new Date()) } })),
  });
}

/** "White cheese (feta, nearest FDC record)" is "White cheese" on a chip. */
export const plainName = (name: string) => name.split(' (')[0].split(',')[0].trim();

export type PlateRow = { name: string; before: number; after: number; share: number };

/** The plate before and after, in the recipe's order; `share` is the part of the old amount that stays. */
export function plateRows(items: Item[], changed: Item[]): PlateRow[] {
  return items.map((i) => {
    const after = changed.find((c) => c.food_id === i.food_id)?.grams ?? 0;
    return { name: i.name, before: i.grams, after, share: i.grams ? after / i.grams : 0 };
  });
}

/** The same food in the shopping bag, however the recipe cooks it. */
const SAME: Record<string, string> = {
  'Boiled egg': 'Eggs',
  'Scrambled eggs': 'Eggs',
  Omelette: 'Eggs',
  'Baked potato with skin': 'Potato',
  'Fried onion': 'Onion',
  'Grilled chicken breast': 'Chicken breast',
  'Toasted bread': 'White bread',
  Macaroni: 'Pasta',
  'Peanut dressing': 'Peanut butter',
};
export const shelfName = (name: string) => SAME[plainName(name)] ?? plainName(name);

/** FoodData Central's group names in shop words; a group that is not here keeps its own name. */
const GROUP: Record<string, string> = {
  'Baked Products': 'Bread and baked',
  'Beef Products': 'Beef',
  'Breakfast Cereals': 'Rice, pasta and grains',
  'Cereal Grains and Pasta': 'Rice, pasta and grains',
  'Dairy and Egg Products': 'Eggs, milk and cheese',
  'Fats and Oils': 'Oil',
  'Finfish and Shellfish Products': 'Fish',
  'Fruits and Fruit Juices': 'Fruit',
  'Legumes and Legume Products': 'Beans and lentils',
  'Nut and Seed Products': 'Nuts and seeds',
  'Poultry Products': 'Chicken and turkey',
  'Spices and Herbs': 'Spices and vinegar',
  'Vegetables and Vegetable Products': 'Vegetables',
};

export type Shelf = { name: string; group: string; ids: string[] };

/** One entry for each food a person would buy, sorted by group and name. */
export function shelves(foods: KitchenFood[]): Shelf[] {
  const by = new Map<string, Shelf>();
  for (const f of foods) {
    const name = shelfName(f.name);
    const seen = by.get(name);
    if (seen) seen.ids.push(f.food_id);
    else by.set(name, { name, group: GROUP[f.category ?? ''] ?? f.category ?? 'Other', ids: [f.food_id] });
  }
  return [...by.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.replace(/s$/, ''));

/** Shelves the listed foods mean: the exact name if there is one ("butter" is not peanut butter), else any name that
 * holds all its words ("rice" is white and brown rice). The person sees every tick and can take it off. */
export function listedShelves(all: Shelf[], listed: string[]): string[] {
  const out = new Set<string>();
  for (const term of listed) {
    const t = words(term);
    if (!t.length) continue;
    const exact = all.filter((s) => words(s.name).join(' ') === t.join(' '));
    const loose = all.filter((s) => t.every((w) => words(s.name).includes(w)));
    for (const s of exact.length ? exact : loose) out.add(s.name);
  }
  return [...out];
}

/** The shelves by group, only those that match the search. */
export function shelfGroups(all: Shelf[], search: string): { group: string; shelves: Shelf[] }[] {
  const q = search.trim().toLowerCase();
  const out = new Map<string, Shelf[]>();
  for (const s of all) if (s.name.toLowerCase().includes(q)) out.set(s.group, [...(out.get(s.group) ?? []), s]);
  return [...out].map(([group, list]) => ({ group, shelves: list }));
}

/** Which one thing to buy opens the most meals; the most useful first. */
export function buyOne(almost: Cook['almost']): { name: string; meals: CookMeal[] }[] {
  const by = new Map<string, CookMeal[]>();
  for (const m of almost) {
    if (!m.missing) continue;
    const name = shelfName(m.missing);
    by.set(name, [...(by.get(name) ?? []), m]);
  }
  return [...by]
    .map(([name, meals]) => ({ name, meals }))
    .sort((a, b) => b.meals.length - a.meals.length || a.name.localeCompare(b.name));
}

/** Ticked foods added to the ones already listed; nothing the person wrote is taken away. */
export function rememberFoods(listed: string[], ticked: string[]): string[] {
  const known = new Set(listed.map((x) => x.toLowerCase()));
  return [...listed, ...ticked.filter((t) => !known.has(t.toLowerCase()))];
}
export const MAX_LISTED = 50; // the profile keeps at most this many foods
