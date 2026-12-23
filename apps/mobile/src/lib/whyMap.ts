/** The steps of the "why" picture: your record → what is in the meal → the check → its source. Nothing is invented:
 * every sentence comes from the stored check, the recipe or the person's own record. */
import type { RecommendationCheck } from '@humantwin/api-client';

import { CHECK_LABEL, RESULT_LABEL, resultTone } from './recommend';

export type MapItem = { name: string; grams: number };
export type MapStep = {
  key: 'you' | 'food' | 'check' | 'source';
  title: string;
  detail: string;
  tone: 'ok' | 'warn' | 'neutral';
  links: { name: string; url: string }[];
};
/** What the person recorded, when their twin is still on the version the check used; otherwise null. */
export type Mine = { allergies: string; medicines: string; day: string } | null;

/** The checks worth drawing: the twin-version check has no food in it. */
export const drawable = (checks: RecommendationCheck[]) => checks.filter((c) => c.check_type !== 'twin_version');

/** Start with a check that did not pass, else with one that did, else with the first. */
export function firstCheck(checks: RecommendationCheck[]): RecommendationCheck | undefined {
  const list = drawable(checks);
  return (
    list.find((c) => resultTone(c.result) === 'warn') ??
    list.find((c) => c.result === 'PASSED' && c.check_type !== 'foods_known') ??
    list[0]
  );
}

/** The ingredients a check names in its own text. */
export function namedItems(check: RecommendationCheck, items: MapItem[]): MapItem[] {
  const text = check.text.toLowerCase();
  return items.filter((i) => text.includes(i.name.toLowerCase()));
}

export function mapSteps(check: RecommendationCheck, items: MapItem[], twinVersion: number, mine: Mine): MapStep[] {
  const tone = resultTone(check.result);
  const kind = check.check_type;
  const from = `From version ${twinVersion} of your twin.`;
  const record =
    kind === 'allergies'
      ? mine?.allergies
      : kind === 'medicines'
        ? mine?.medicines
        : kind === 'clinical_limits'
          ? mine?.day
          : null;
  const you = {
    allergies: 'Your allergies',
    medicines: 'Your medicines',
    clinical_limits: 'You and your day',
    foods_known: 'Your twin',
    twin_version: 'Your twin',
  }[kind];
  const hit = tone === 'warn' ? namedItems(check, items) : [];
  const shown = hit.length ? hit : items;
  return [
    { key: 'you', title: you, detail: record ? `${record}. ${from}` : from, tone: 'neutral', links: [] },
    {
      key: 'food',
      title: hit.length ? hit.map((i) => i.name).join(', ') : `All ${items.length} ingredients`,
      detail: shown.map((i) => `${i.name}, ${i.grams} g`).join('\n'),
      tone: hit.length ? 'warn' : 'neutral',
      links: [],
    },
    {
      key: 'check',
      title: `${CHECK_LABEL[kind]}: ${RESULT_LABEL[check.result].toLowerCase()}`,
      detail: check.rule ? `${check.text}\nRule ${check.rule}: ${check.rule_text ?? ''}` : check.text,
      tone,
      links: [],
    },
    {
      key: 'source',
      title: check.sources.length
        ? check.sources.length === 1
          ? 'Its source'
          : `Its ${check.sources.length} sources`
        : 'No outside source',
      detail: check.sources.length
        ? 'Open it and read it yourself.'
        : 'This result rests on your own record, the recipe and the app’s knowledge graph; the check lists no document.',
      tone: 'neutral',
      links: check.sources.map((s) => ({ name: s.name, url: s.url })),
    },
  ];
}
