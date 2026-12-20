/**
 * What each part of the 3D body shows (INC-08 part 1). Only the person's own records, never a health verdict:
 * a part with records glows, a part without records stays grey and says "not recorded". Unknown is never zero.
 */
import type { Medication, Profile, Progress } from '@humantwin/api-client';
import type { Href } from 'expo-router';

import { describeNutrient, findNutrient } from '../meals';
import { formatMinutes } from '../records';

export type PartId = 'head' | 'torso' | 'arms' | 'legs' | 'body';
export const PARTS: PartId[] = ['head', 'torso', 'arms', 'legs', 'body'];

export type PartInfo = {
  id: PartId;
  title: string;
  about: string; // what this part stands for, said plainly
  recorded: boolean;
  lines: string[];
  link: { label: string; href: Href };
};

export type BodyData = {
  today: string;
  progress?: Progress;
  profile?: Profile;
  medications?: Medication[];
};

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const day = (iso: string, today: string) => (iso === today ? 'today' : iso);

/** The newest day in the progress window that has a value for `key`. */
function latest<K extends 'sleep_min' | 'stress' | 'steps' | 'exercise_min'>(p: Progress | undefined, key: K) {
  const days = [...(p?.days ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const hit = days.find((d) => d[key] !== null && d[key] !== undefined);
  return hit ? { date: hit.date, value: Number(hit[key]) } : null;
}

function head(d: BodyData): PartInfo {
  const sleep = latest(d.progress, 'sleep_min');
  const stress = latest(d.progress, 'stress');
  const lines = [
    sleep ? `Sleep: ${formatMinutes(sleep.value)} (${day(sleep.date, d.today)})` : 'Sleep: not recorded this week',
    stress ? `Stress: ${stress.value} of 10 (${day(stress.date, d.today)})` : 'Stress: not recorded this week',
  ];
  return {
    id: 'head',
    title: 'Head',
    about: 'Sleep and stress you recorded',
    recorded: !!(sleep || stress),
    lines,
    link: { label: 'Add a record', href: '/records/add' },
  };
}

function torso(d: BodyData): PartInfo {
  const t = d.progress?.days.find((x) => x.date === d.today);
  const meals = t?.meals ?? 0;
  const lines: string[] = [];
  if (!meals) lines.push('No meal logged today, so today’s nutrients are unknown');
  else {
    lines.push(`${meals} meal${meals === 1 ? '' : 's'} logged today`);
    for (const key of ['energy_kcal', 'protein', 'sodium'] as const) {
      const n = findNutrient(t?.nutrition?.nutrients, key);
      if (n) lines.push(`${n.label}: ${describeNutrient(n)}`);
    }
  }
  return {
    id: 'torso',
    title: 'Stomach',
    about: 'What you ate today, from the meals you logged',
    recorded: meals > 0,
    lines,
    link: { label: 'Add a meal', href: '/meals/add' },
  };
}

function arms(d: BodyData): PartInfo {
  const labs = [...(d.profile?.labs ?? [])].sort((a, b) => b.test_date.localeCompare(a.test_date));
  const lines = labs.length
    ? labs.slice(0, 4).map((l) => `${l.test_name}: ${l.value} ${l.unit ?? ''} (${l.test_date})`.replace(/\s+/g, ' '))
    : ['No lab results entered'];
  return {
    id: 'arms',
    title: 'Arms',
    about: 'Lab results you entered, as written on the report',
    recorded: labs.length > 0,
    lines,
    link: { label: 'Lab results', href: '/profile/labs' },
  };
}

function legs(d: BodyData): PartInfo {
  const steps = latest(d.progress, 'steps');
  const exercise = latest(d.progress, 'exercise_min');
  const lines = [
    steps ? `Steps: ${n0(steps.value)} (${day(steps.date, d.today)})` : 'Steps: not recorded this week',
    exercise
      ? `Exercise: ${formatMinutes(exercise.value)} (${day(exercise.date, d.today)})`
      : 'Exercise: not recorded this week',
  ];
  return {
    id: 'legs',
    title: 'Legs',
    about: 'Steps and exercise you recorded',
    recorded: !!(steps || exercise),
    lines,
    link: { label: 'Add a record', href: '/records/add' },
  };
}

function body(d: BodyData): PartInfo {
  const p = d.profile;
  const weights = [...(d.progress?.weights ?? [])];
  const last = weights.at(-1);
  const lines = [
    last
      ? `Weight: ${last.value_kg} kg (${day(last.local_date, d.today)})`
      : p?.weight
        ? `Weight: ${p.weight.value_kg} kg`
        : 'Weight: not recorded',
    p?.height_cm != null ? `Height: ${p.height_cm} cm` : 'Height: not recorded',
    p?.twin.current_version ? `Twin version ${p.twin.current_version}` : 'No twin version yet',
  ];
  return {
    id: 'body',
    title: 'Whole body',
    about: 'Weight and height; try a meal change below to see the weight model',
    recorded: !!(last || p?.weight || p?.height_cm != null),
    lines,
    link: { label: 'Progress', href: '/progress' },
  };
}

export function buildParts(d: BodyData): Record<PartId, PartInfo> {
  return { head: head(d), torso: torso(d), arms: arms(d), legs: legs(d), body: body(d) };
}

/** The small marks beside the body. A blank allergy answer is "not answered", never "none". */
export function badges(d: BodyData) {
  const p = d.profile;
  const allergies = !p
    ? null
    : p.allergies_declared === 'unknown'
      ? 'Allergies: not answered'
      : p.allergies_declared === 'none'
        ? 'Allergies: none'
        : `Allergies: ${p.allergies.map((a) => a.allergen).join(', ')}`;
  const active = (d.medications ?? []).filter((m) => m.active);
  const medicines = d.medications ? (active.length ? `Medicines: ${active.length}` : 'Medicines: none recorded') : null;
  return { allergies, medicines };
}
