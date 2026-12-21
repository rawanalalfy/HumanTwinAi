import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Meal, Profile, Progress, Recommendation } from '@humantwin/api-client';
import { fireEvent, render, screen } from '@testing-library/react-native';

// jest.mock calls below are hoisted above these imports by babel-jest.
import TodayScreen, { referenceOf } from '@/app/(tabs)/index';
import TwinScreen from '@/app/(tabs)/twin';
import { fillFor, KG_PER_FIGURE } from '@/components/HoloPair';
import { bySlot } from '@/components/todayMeals';
import { ringFill, type RingSpec } from '@/components/viz';
import { localDate } from '@/lib/meals';

const mockPush = jest.fn();
let mockProgress: Progress | undefined;
let mockProfile: Profile | undefined;
let mockRec: Recommendation | null = null;
let mockMeals: Meal[] = [];
jest.mock('expo-gl', () => ({ GLView: () => null })); // no GL in tests: the drawing is checked on the phone
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: () => undefined,
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { name: 'Mona Ali', email: 'm@example.org' } }) }));
jest.mock('@/lib/api', () => ({ useHealth: () => ({ data: undefined, isLoading: false, isError: false }) }));
jest.mock('@/lib/sharing', () => ({ useSharing: () => ({ data: undefined }) }));
jest.mock('@/components/records', () => ({ QuickAdd: () => null, RecordRow: () => null }));
jest.mock('@/lib/queries', () => ({
  useProgress: () => ({ data: mockProgress, isLoading: false }),
  useProfile: () => ({ data: mockProfile, isLoading: false }),
  useMedications: () => ({ data: [] }),
  useDailyRecords: () => ({ data: [] }),
  useMeals: () => ({ data: mockMeals }),
  useLatestRecommendation: () => ({ data: mockRec, isLoading: false }),
}));

const TODAY = localDate(new Date());
const nutrient = (key: string, value: number | null, complete = true) => ({
  key,
  label: key,
  unit: '',
  value,
  complete,
  missing_from: [],
});
const target = (key: string, lower: number | null, upper: number | null) => ({
  key,
  label: key,
  lower,
  upper,
  unit: '',
  note: '',
  source: { name: 'Dietary Reference Intakes', url: 'https://example.org' },
});
const progress = (nutrients: ReturnType<typeof nutrient>[] | null, extra: Record<string, unknown> = {}) =>
  ({
    days: [
      {
        date: TODAY,
        meals: nutrients ? 2 : 0,
        nutrition: nutrients ? { nutrients } : null,
        steps: null,
        sleep_min: null,
        ...extra,
      },
    ],
    weights: [],
    targets: [target('energy_kcal', 2138, 2680), target('protein', 46, null), target('sodium', null, 2300)],
    targets_missing: null,
  }) as unknown as Progress;
const profile = (over: Record<string, unknown> = {}) =>
  ({
    allergies_declared: 'unknown',
    conditions_declared: 'none',
    allergies: [],
    conditions: [],
    goals: [],
    labs: [],
    preferences: {},
    weight: null,
    height_cm: 170,
    date_of_birth: '1990-01-01',
    unknown: ['sex', 'weight_kg', 'allergies', 'goal'],
    twin: { current_version: 3 },
    ...over,
  }) as unknown as Profile;

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress = progress(null);
  mockProfile = profile();
  mockRec = null;
});

describe('rings', () => {
  const ring = (value: number | null, reference: RingSpec['reference']): RingSpec => ({
    key: 'x',
    label: 'X',
    unit: 'g',
    value,
    reference,
    color: '#000',
  });
  it('fill towards a cited reference and mark an amount over an upper limit', () => {
    expect(ringFill(ring(23, { amount: 46, kind: 'atLeast' }))).toEqual({ fill: 0.5, over: false });
    expect(ringFill(ring(60, { amount: 46, kind: 'atLeast' })).over).toBe(false); // more protein is not "over"
    expect(ringFill(ring(2500, { amount: 2300, kind: 'atMost' }))).toEqual({ fill: 1, over: true });
  });
  it('stay empty when the amount is unknown or there is no reference', () => {
    expect(ringFill(ring(null, { amount: 46, kind: 'atLeast' })).fill).toBe(0);
    expect(ringFill(ring(30, null)).fill).toBe(0);
  });
  it('read the reference table: a range, an upper limit or a lower target', () => {
    expect(referenceOf(target('e', 2000, 2500))).toEqual({ amount: 2000, kind: 'range', upper: 2500 });
    expect(referenceOf(target('s', null, 2300))).toEqual({ amount: 2300, kind: 'atMost' });
    expect(referenceOf(target('p', 46, null))).toEqual({ amount: 46, kind: 'atLeast' });
    expect(referenceOf(undefined)).toBeNull();
  });
});

describe('hologram fill', () => {
  it('rises half the figure per kilogram, with the range as a glow', () => {
    expect(KG_PER_FIGURE).toBe(2);
    expect(fillFor({ kg: -1, low: -1.5, high: -0.5 })).toEqual({ level: 0.5, low: 0.25, high: 0.75 });
  });
  it('starts the glow at zero when the range crosses no change, and never overflows', () => {
    expect(fillFor({ kg: 0.2, low: -0.4, high: 0.8 }).low).toBe(0);
    expect(fillFor({ kg: -9, low: -12, high: -6 }).level).toBe(1);
  });
});

describe('Today', () => {
  it('shows unknown, not zero, when no meal was entered, and stats as not recorded', async () => {
    await render(<TodayScreen />);
    expect(screen.getByText('No meals entered today.')).toBeTruthy();
    expect(screen.getByTestId('ring-protein').props.accessibilityLabel).toMatch(/Protein: not logged, aim 46\+/);
    expect(screen.getByTestId('ring-fibre').props.accessibilityLabel).toMatch(/no reference/);
    expect(screen.getByTestId('stat-steps').props.accessibilityLabel).toBe('Steps: not recorded');
  });

  it('writes partial totals as "at least" and flags an amount over a limit', async () => {
    mockProgress = progress([nutrient('protein', 30, false), nutrient('sodium', 2600)]);
    await render(<TodayScreen />);
    expect(screen.getByTestId('ring-protein').props.accessibilityLabel).toMatch(/at least 30/);
    expect(screen.getByTestId('ring-sodium').props.accessibilityLabel).toMatch(/limit 2,300, over the limit/);
  });

  it('shows the next meal with each check and no overall verdict, and opens suggestions and the profile', async () => {
    mockRec = {
      status: 'RELEASED',
      twin_version: 3,
      meal: { name: 'Lentil soup' },
      checks: [
        { check_type: 'allergies', result: 'PASSED' },
        { check_type: 'medicines', result: 'UNRESOLVED' },
      ],
    } as unknown as Recommendation;
    await render(<TodayScreen />);
    expect(screen.getByText('Lentil soup')).toBeTruthy();
    expect(screen.getByLabelText('Medicines: Unresolved')).toBeTruthy();
    expect(screen.queryByText(/safe/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('next-meal'));
    expect(mockPush).toHaveBeenCalledWith('/suggest');
    await fireEvent.press(screen.getByTestId('open-me'));
    expect(mockPush).toHaveBeenCalledWith('/me');
  });
});

describe('Twin tab', () => {
  it('counts answered questions and lists what is still unknown, each one tappable', async () => {
    await render(<TwinScreen />);
    expect(screen.getByText('3 of 7')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('missing-allergies'));
    expect(mockPush).toHaveBeenCalledWith('/profile/allergies');
    expect(screen.getByTestId('tile-allergies').props.accessibilityLabel).toMatch(/Unknown: not answered yet/);
  });

  it('opens each part of the twin where it is edited', async () => {
    await render(<TwinScreen />);
    await fireEvent.press(screen.getByTestId('tile-history'));
    expect(mockPush).toHaveBeenCalledWith('/twin/history');
  });
});

describe("today's meals under the rings", () => {
  const meal = (id: string, meal_type: string | null, at: string, kcal: number | null) =>
    ({
      meal_id: id,
      meal_type,
      meal_time: `${TODAY}T${at}:00+02:00`,
      local_date: TODAY,
      items: [{ name: 'Rice, white, cooked', grams: 200, unit: 'g' }],
      totals: { complete: true, nutrients: kcal === null ? [] : [nutrient('energy_kcal', kcal)] },
    }) as unknown as Meal;

  it('groups by meal type in time order, with Other only for untagged meals', () => {
    const rows = bySlot([meal('b', 'lunch', '14:00', 300), meal('a', 'lunch', '12:00', 200)]);
    expect(rows.map((r) => r.slot.label)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    expect(rows[1].meals.map((m) => m.meal_id)).toEqual(['a', 'b']);
    expect(bySlot([meal('c', null, '10:00', 100)]).at(-1)?.slot.label).toBe('Other');
  });

  it('shows the logged meals under their type, "Not logged yet" elsewhere, and keeps the rings', async () => {
    mockMeals = [meal('m1', 'breakfast', '08:30', 472)];
    await render(<TodayScreen />);
    expect(screen.getByTestId('today-totals')).toBeTruthy();
    expect(screen.getByTestId('today-meal-m1')).toBeTruthy();
    expect(screen.getAllByText('Not logged yet')).toHaveLength(3);
    expect(screen.queryByText(/0 kcal/)).toBeNull();
    await fireEvent.press(screen.getByTestId('add-lunch'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/meals/add', params: { meal_type: 'lunch' } });
    mockMeals = [];
  });
});
