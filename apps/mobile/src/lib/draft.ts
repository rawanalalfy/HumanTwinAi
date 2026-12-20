/** A meal the assistant prepared, handed to the meal form once. It lives in memory only and is never saved. */
import type { MealFormInitial } from '@/components/meal';

let draft: MealFormInitial | null = null;

export function setMealDraft(d: MealFormInitial) {
  draft = d;
}

export function takeMealDraft(): MealFormInitial | null {
  const d = draft;
  draft = null;
  return d;
}
