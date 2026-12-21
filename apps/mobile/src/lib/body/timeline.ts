/**
 * Twin time machine: which part of the hologram each change in a twin version belongs to.
 * The parts mean what they mean on the Twin tab: head = sleep and stress, stomach = meals, arms = lab results,
 * legs = steps and exercise, whole body = everything about the person (body, allergies, medicines, goals...).
 */
import type { TwinChange, TwinVersion } from '@humantwin/api-client';

import type { PartId } from './parts';

const HEAD_KEYS = ['sleep_min', 'stress', 'energy', 'symptoms'];
const LEG_KEYS = ['steps', 'exercise_min', 'exercise_km', 'activity_level', 'routines'];

const changed = (c: TwinChange, keys: string[]) => {
  const before = (c.before ?? {}) as Record<string, unknown>;
  const after = (c.after ?? {}) as Record<string, unknown>;
  return keys.some((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
};

/** The parts one change lights. A daily record can touch the head (sleep, stress) and the legs (steps) at once. */
export function partsOfChange(c: TwinChange): PartId[] {
  switch (c.section) {
    case 'intake':
      return ['torso'];
    case 'labs':
      return ['arms'];
    case 'lifestyle': {
      const parts: PartId[] = [];
      if (changed(c, HEAD_KEYS)) parts.push('head');
      if (changed(c, LEG_KEYS)) parts.push('legs');
      return parts.length ? parts : ['body'];
    }
    default:
      return ['body'];
  }
}

/** Every part a version changed, as the on/off map the hologram is painted with. */
export function litParts(v: Pick<TwinVersion, 'changes'> | undefined): Record<PartId, boolean> {
  const lit: Record<PartId, boolean> = { head: false, torso: false, arms: false, legs: false, body: false };
  for (const c of v?.changes ?? []) for (const p of partsOfChange(c)) lit[p] = true;
  return lit;
}
