/** Data hooks and small rules for the week plan, the menu check, the vitamin K tracker and the weekly report. */
import type { MealPlan, MealPlanIn, MenuLine, PlanSlot, Progress, ShoppingRow } from '@humantwin/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from './api';
import { localDate, localIso } from './meals';

export const extraKeys = {
  plans: ['plans'] as const,
  vitaminK: ['progress', 'vitamin-k'] as const,
};

export function useLatestPlan() {
  return useQuery({
    queryKey: [...extraKeys.plans, 'latest'] as const,
    queryFn: async () => unwrap(await api.GET('/api/v1/plans', { params: { query: { limit: 1 } } }))[0] ?? null,
    refetchInterval: (q) => (q.state.data?.status === 'queued' ? 800 : false),
  });
}

export function useMakePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, key }: { body: MealPlanIn; key: string }) =>
      unwrap(await api.POST('/api/v1/plans', { body, params: { header: { 'Idempotency-Key': key } } })),
    onSuccess: (p) => client.setQueryData([...extraKeys.plans, 'latest'], p),
  });
}

export function useVitaminK(days = 14) {
  return useQuery({
    queryKey: [...extraKeys.vitaminK, days] as const,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/progress/vitamin-k', { params: { query: { local_time: localIso(new Date()), days } } }),
      ),
  });
}

export function useMenuCheck() {
  return useMutation({
    mutationFn: async (text: string) =>
      unwrap(await api.POST('/api/v1/assistant/menu-check', { body: { text, local_time: localIso(new Date()) } })),
  });
}

export function weekRange(today: Date): { start: string; end: string } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  return { start: localDate(start), end: localDate(today) };
}

export const isPlanned = (s: PlanSlot) => s.meal !== null;

export function plannedCount(plan: MealPlan): { planned: number; slots: number } {
  const slots = plan.days.flatMap((d) => d.slots);
  return { planned: slots.filter(isPlanned).length, slots: slots.length };
}

/** The shopping list grouped by FoodData Central category, categories in the order the server sorted them. */
export function shoppingGroups(rows: ShoppingRow[]): { category: string; rows: ShoppingRow[] }[] {
  const out: { category: string; rows: ShoppingRow[] }[] = [];
  for (const r of rows) {
    const category = r.category ?? 'Other';
    const last = out[out.length - 1];
    if (last && last.category === category) last.rows.push(r);
    else out.push({ category, rows: [r] });
  }
  return out;
}

export const formatGrams = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${Math.round(g)} g`);

export const MENU_OUTCOME: Record<MenuLine['outcome'], { label: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  conflict: { label: 'Conflict with your records', tone: 'warn' },
  ask: { label: 'Ask the staff', tone: 'neutral' },
  no_conflict_found: { label: 'No conflict found', tone: 'ok' },
  not_recognised: { label: 'Not recognised', tone: 'neutral' },
};

/** Which menu lines come first: conflicts, then questions for the staff, then the rest. */
export const MENU_ORDER: MenuLine['outcome'][] = ['conflict', 'ask', 'no_conflict_found', 'not_recognised'];

export type ReportInput = {
  start: string;
  end: string;
  name: string | null;
  version: number | null;
  versionsThisWeek: number;
  daysWithMeals: number;
  averages: {
    key: string;
    label: string;
    unit: string;
    average: number | null;
    days_counted: number;
    days_left_out: number;
  }[];
  targets: Pick<Progress['targets'][number], 'key' | 'label' | 'lower' | 'upper' | 'unit' | 'source'>[];
  weights: { local_date: string; value_kg: number }[];
  recommendations: { released: number; withheld: number; needs_information: number };
  adherence: { followed: number; partly: number; declined: number; unanswered: number };
  allergies: string;
  medicines: string[];
};

const num = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ''));

/** Plain text for the dietitian: every number comes from the server, and unknown stays unknown. */
export function reportText(r: ReportInput): string {
  const lines = [
    `HumanTwin weekly report${r.name ? ` · ${r.name}` : ''}`,
    `${r.start} to ${r.end} · twin version ${r.version ?? 'unknown'} (${r.versionsThisWeek} new this week)`,
    '',
    `Days with meals logged: ${r.daysWithMeals} of 7`,
    'Daily averages (complete days only):',
    ...r.averages.map((a) => {
      const t = r.targets.find((x) => x.key === a.key);
      const ref =
        t && (t.lower !== null || t.upper !== null)
          ? ` · reference ${t.lower !== null ? num(t.lower) : ''}${t.lower !== null && t.upper !== null ? '–' : ''}${
              t.upper !== null ? `${t.lower === null ? 'at most ' : ''}${num(t.upper)}` : ''
            } ${t.unit} (${t.source.name})`
          : '';
      const left = a.days_left_out
        ? `, ${a.days_left_out} incomplete day${a.days_left_out === 1 ? '' : 's'} left out`
        : '';
      return `- ${a.label}: ${a.average === null ? 'unknown' : `${num(a.average)} ${a.unit}`} (${a.days_counted} day${
        a.days_counted === 1 ? '' : 's'
      }${left})${ref}`;
    }),
    '',
    r.weights.length
      ? `Weight: ${r.weights.map((w) => `${w.local_date} ${num(w.value_kg)} kg`).join(', ')}`
      : 'Weight: not measured this week',
    `Suggestions: ${r.recommendations.released} given, ${r.recommendations.withheld} withheld, ${r.recommendations.needs_information} waiting for information`,
    `Answers on suggestions: ${r.adherence.followed} followed, ${r.adherence.partly} partly, ${r.adherence.declined} declined, ${r.adherence.unanswered} not answered`,
    '',
    `Allergies: ${r.allergies}`,
    `Medicines: ${r.medicines.length ? r.medicines.join(', ') : 'none recorded'}`,
    '',
    'Numbers come from the logged meals (USDA FoodData Central) and the Dietary Reference Intakes. This report is not a diagnosis.',
  ];
  return lines.join('\n');
}
