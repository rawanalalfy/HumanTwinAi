/** A meal the assistant prepared, handed to the meal form once. It lives in memory only and is never saved. */
import type { MealFormInitial } from '@/components/meal';

/** `by` names what prepared the meal, for the sentence above the form; the assistant when it is not given. */
type Draft = MealFormInitial & { by?: string };

let draft: Draft | null = null;

export function setMealDraft(d: Draft) {
  draft = d;
}

export function takeMealDraft(): Draft | null {
  const d = draft;
  draft = null;
  return d;
}
