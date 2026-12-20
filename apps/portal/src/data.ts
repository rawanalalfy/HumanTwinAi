/** Small data hooks: load on mount, reload on demand. No cache library is needed for a handful of pages. */
import { useEffect, useState } from 'react';

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const id = JSON.stringify(deps);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ id: string; data?: T; error: string | null }>({ id: '', error: null });
  useEffect(() => {
    let live = true;
    load()
      .then((data) => live && setState({ id, data, error: null }))
      .catch((e: Error) => live && setState({ id, error: e.message }));
    return () => {
      live = false;
    };
    // `load` is a new function on every render; `id` names what it loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tick]);
  const mine = state.id === id; // the answer for these inputs, not for the page before
  return {
    data: mine ? state.data : undefined,
    error: mine ? state.error : null,
    reload: () => setTick((t) => t + 1),
  };
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type Nutrient = { key: string; label: string; unit: string; value?: number | string | null; complete: boolean };

/** "640 kcal", "at least 12 g", "unknown": unknown is never zero. */
export function amount(n: Nutrient | undefined): string {
  if (!n || n.value === null || n.value === undefined) return 'unknown';
  const v = Number(n.value);
  const text = `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${n.unit}`;
  return n.complete ? text : `at least ${text}`;
}

export const pick = (list: Nutrient[] | undefined, key: string) => list?.find((n) => n.key === key);

export const SCOPE_LABEL: Record<string, string> = {
  profile: 'Profile',
  meals: 'Meals',
  daily_records: 'Daily records',
  medications: 'Medicines',
  recommendations: 'Suggestions',
};
