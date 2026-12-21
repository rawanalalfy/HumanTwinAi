/** Short one-line descriptions of each part of the twin, shared by the Twin tab and the account page. */
import type { Profile, Sharing } from '@humantwin/api-client';

import { goalLabel } from '@/components/profile';

/** The seven questions whose answer the server reports as unknown until given (GET /profile `unknown`). */
export const QUESTIONS = ['date_of_birth', 'sex', 'height_cm', 'weight_kg', 'allergies', 'conditions', 'goal'] as const;

export const QUESTION_LABEL: Record<string, string> = {
  date_of_birth: 'Date of birth',
  sex: 'Sex',
  height_cm: 'Height',
  weight_kg: 'Weight',
  allergies: 'Allergies',
  conditions: 'Health conditions',
  goal: 'Goal',
};

export const QUESTION_HREF: Record<
  string,
  '/profile/about' | '/profile/allergies' | '/profile/conditions' | '/profile/goals'
> = {
  date_of_birth: '/profile/about',
  sex: '/profile/about',
  height_cm: '/profile/about',
  weight_kg: '/profile/about',
  allergies: '/profile/allergies',
  conditions: '/profile/conditions',
  goal: '/profile/goals',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function summary(p: Profile | undefined) {
  if (!p) return {} as Record<string, string>;
  const declared = (d: string, n: number, none: string) =>
    d === 'unknown' ? 'Unknown: not answered yet' : d === 'none' ? none : `${n} listed`;
  const about = [
    p.date_of_birth ? `born ${p.date_of_birth}` : null,
    p.height_cm != null ? `${p.height_cm} cm` : null,
    p.weight ? `${p.weight.value_kg} kg` : null,
  ].filter(Boolean);
  const unchecked = p.allergies.filter((a) => !a.checkable).length;
  return {
    about: about.length ? about.join(' · ') : 'Unknown: not given yet',
    allergies:
      (p.allergies_declared === 'listed' && p.allergies.length
        ? p.allergies.map((a) => a.allergen).join(', ')
        : declared(p.allergies_declared, p.allergies.length, 'None')) +
      (unchecked ? ` · ${unchecked} cannot be checked` : ''),
    conditions: declared(p.conditions_declared, p.conditions.length, 'None'),
    goals: p.goals.length ? p.goals.map((g) => goalLabel(g.goal_type)).join(', ') : 'No goal yet',
    preferences: `${plural((p.preferences.dietary_rule ?? []).length, 'rule')} · ${plural((p.preferences.like ?? []).length, 'like')}`,
    labs: p.labs.length ? `${p.labs.length} results` : 'None entered',
    twin: p.twin.current_version ? `Version ${p.twin.current_version}` : 'No version yet',
  };
}

export function sharingDetail(d: Sharing | undefined): string | undefined {
  if (!d) return undefined;
  if (d.active.length) return `Shared with ${d.active.map((p) => p.dietitian_name).join(', ')}`;
  return d.invites.length ? 'Code waiting to be used' : 'Not shared';
}
