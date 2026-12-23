/** The week as story cards. Every number comes from the server's progress, meals and twin versions; a card without
 * data is left out or says what is missing, and nothing is scored or judged. */
import type { Meal, Progress, TwinVersion } from '@humantwin/api-client';

import type { PartId } from './body/parts';
import { litParts } from './body/timeline';
import { findNutrient } from './meals';
import { formatMinutes } from './records';

export type StoryCard = {
  key: 'cover' | 'day' | 'food' | 'twin' | 'move' | 'end';
  label: string;
  big: string;
  text: string;
  note?: string;
  lit: Record<PartId, boolean>;
};
export type StoryInput = {
  name: string | null;
  start: string;
  end: string;
  progress: Progress;
  meals: Meal[];
  versions: TwinVersion[];
};

const NONE: Record<PartId, boolean> = { head: false, torso: false, arms: false, legs: false, body: false };
const ALL: Record<PartId, boolean> = { head: true, torso: true, arms: true, legs: true, body: true };
const COMPARED = ['energy_kcal', 'protein', 'fibre', 'sodium'];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const asDate = (iso: string) => new Date(`${iso}T12:00:00`);
export const weekday = (iso: string) => asDate(iso).toLocaleDateString('en-GB', { weekday: 'long' });
const dayMonth = (iso: string) => asDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

/** The day whose logged meals met the most references. Only days whose compared nutrients are all complete count. */
export function closestDay(p: Progress): { date: string; met: string[]; of: number } | null {
  const targets = p.targets.filter((t) => COMPARED.includes(t.key) && (t.lower !== null || t.upper !== null));
  let best: { date: string; met: string[]; of: number } | null = null;
  for (const d of p.days) {
    if (!targets.length || !d.meals || !d.nutrition) continue;
    const values = targets.map((t) => ({ t, n: findNutrient(d.nutrition!.nutrients, t.key) }));
    if (values.some(({ n }) => !n || n.value === null || !n.complete)) continue;
    const met = values
      .filter(({ t, n }) => (t.lower === null || n!.value! >= t.lower) && (t.upper === null || n!.value! <= t.upper))
      .map(({ t }) => t.label.toLowerCase());
    if (!best || met.length > best.met.length) best = { date: d.date, met, of: targets.length };
  }
  return best?.met.length ? best : null;
}

/** The food that is in the most logged meals; null when no food was logged twice. */
export function favouriteFood(meals: Meal[]): { name: string; meals: number } | null {
  const by = new Map<string, { name: string; meals: number }>();
  for (const m of meals)
    for (const [id, name] of new Map(m.items.map((i) => [i.food_id, i.name]))) {
      const seen = by.get(id);
      if (seen) seen.meals += 1;
      else by.set(id, { name, meals: 1 });
    }
  const top = [...by.values()].sort((a, b) => b.meals - a.meals || a.name.localeCompare(b.name))[0];
  return top && top.meals > 1 ? top : null;
}

export function storyCards({ name, start, end, progress: p, meals, versions }: StoryInput): StoryCard[] {
  const cards: StoryCard[] = [
    {
      key: 'cover',
      label: `${dayMonth(start)} to ${dayMonth(end)}`,
      big: name ? `${name.split(' ')[0]}, this was your week` : 'This was your week',
      text: p.days_with_meals
        ? `You logged meals on ${p.days_with_meals} of 7 days.`
        : 'No meals were logged this week.',
      lit: ALL,
    },
  ];
  const day = closestDay(p);
  if (day)
    cards.push({
      key: 'day',
      label: 'Closest to your references',
      big: weekday(day.date),
      text: `What you logged met ${day.met.length} of ${day.of}: ${day.met.join(', ')}.`,
      note: 'Compared with the Dietary Reference Intakes. Food that was not logged is not counted.',
      lit: { ...NONE, torso: true },
    });
  const food = favouriteFood(meals);
  if (food)
    cards.push({
      key: 'food',
      label: 'Most logged',
      big: food.name.split(',')[0],
      text: `It was in ${plural(food.meals, 'meal')} this week.`,
      lit: { ...NONE, torso: true },
    });
  const mine = versions.filter((v) => localDay(v.created_at) >= start && localDay(v.created_at) <= end);
  if (mine.length) {
    const lit = { ...NONE };
    for (const v of mine) for (const [k, on] of Object.entries(litParts(v))) if (on) lit[k as PartId] = true;
    const newest = Math.max(...mine.map((v) => v.version));
    cards.push({
      key: 'twin',
      label: 'Your twin',
      big: `${plural(mine.length, 'new version')}`,
      text: `It is now on version ${newest}. The glowing parts are the ones your records changed.`,
      lit,
    });
  }
  const steps = p.days.filter((d) => d.steps !== null);
  const sleep = p.days.filter((d) => d.sleep_min !== null);
  if (steps.length || sleep.length) {
    const total = steps.reduce((a, d) => a + (d.steps ?? 0), 0);
    const rest = sleep.reduce((a, d) => a + (d.sleep_min ?? 0), 0) / (sleep.length || 1);
    const slept = `${formatMinutes(Math.round(rest))} of sleep on average, from ${plural(sleep.length, 'recorded night')}.`;
    cards.push({
      key: 'move',
      label: 'Moving and resting',
      big: steps.length ? `${total.toLocaleString('en-US')} steps` : formatMinutes(Math.round(rest)),
      text: [
        steps.length ? `On ${plural(steps.length, 'recorded day')}.` : null,
        sleep.length ? slept : 'Sleep was not recorded.',
      ]
        .filter(Boolean)
        .join(' '),
      lit: { ...NONE, legs: steps.length > 0, head: sleep.length > 0 },
    });
  }
  cards.push({
    key: 'end',
    label: 'That was it',
    big: 'See you next week',
    text: 'All the numbers, with their sources, are in your weekly report.',
    lit: ALL,
  });
  return cards;
}

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
