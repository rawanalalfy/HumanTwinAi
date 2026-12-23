import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Cook, FixPlate, Kitchen, Meal, Progress, RecommendationCheck, TwinVersion } from '@humantwin/api-client';
import { fireEvent, render, screen } from '@testing-library/react-native';

import AssistantScreen from '@/app/assistant';
import CookScreen from '@/app/cook';
import FixPlateScreen from '@/app/fix';
import StoryScreen from '@/app/story';
import { WhyMap } from '@/components/whyMap';
import { takeMealDraft } from '@/lib/draft';
import { buyOne, listedShelves, rememberFoods, shelfGroups, shelves } from '@/lib/plate';
import { closestDay, favouriteFood, storyCards } from '@/lib/story';
import { firstCheck, mapSteps } from '@/lib/whyMap';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCook = jest.fn();
const mockSave = jest.fn(async (_: unknown) => ({ twin_version: 8 }));
let mockFix: FixPlate | undefined;
let mockCookOut: Cook | undefined;
let mockKitchen: Kitchen | undefined;
let mockProgress: Progress;
let mockMeals: Meal[] = [];
let mockVersions: TwinVersion[] = [];
const mockProfile = {
  allergies_declared: 'listed',
  conditions_declared: 'none',
  allergies: [{ allergen: 'Peanut', checkable: true }],
  conditions: [],
  goals: [],
  labs: [],
  preferences: { availability: [{ value: 'lentils' }] },
  twin: { current_version: 7 },
};

jest.mock('expo-gl', () => ({ GLView: () => null }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }),
  useLocalSearchParams: () => ({ meal: 'm1' }),
  useFocusEffect: () => undefined,
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { name: 'Mona Ali' } }) }));
jest.mock('@/components/records', () => ({ useExerciseLabel: () => (x: string) => x }));
jest.mock('@/lib/queries', () => ({
  useProfile: () => ({ data: mockProfile }),
  useMedications: () => ({ data: [] }),
  useSaveProfile: () => ({ mutateAsync: mockSave, isPending: false, error: null }),
  useProgress: () => ({ data: mockProgress }),
  useMeals: () => ({ data: mockMeals }),
  useTwinVersions: () => ({ data: mockVersions }),
  useAddRecords: () => ({ mutateAsync: jest.fn(), isPending: false, error: null }),
  useIdempotencyKey: () => ({ key: 'k', renew: jest.fn() }),
}));
jest.mock('@/lib/plate', () => {
  const real = jest.requireActual('@/lib/plate') as object;
  return {
    ...real,
    useFixPlate: () => ({ data: mockFix, isLoading: false, error: null, refetch: jest.fn() }),
    useKitchen: () => ({ data: mockKitchen, isLoading: false, error: null }),
    useCook: () => ({ mutate: mockCook, reset: jest.fn(), isPending: false, error: null, data: mockCookOut }),
  };
});

const item = (id: string, name: string, grams: number) => ({ food_id: id, name, grams, fdc_id: '1', food_name: name });
const totals = { complete: true, nutrients: [] };
const check = (over: Partial<RecommendationCheck> = {}): RecommendationCheck => ({
  check_type: 'allergies',
  result: 'PASSED',
  text: 'No ingredient is linked in the knowledge graph to Peanut.',
  rule: null,
  rule_text: null,
  sources: [],
  queries_run: 1,
  ...over,
});
const FAILED = check({
  result: 'FAILED',
  text: 'Peanut dressing is linked to your recorded Peanut allergy.',
  rule: 'R1',
  rule_text: 'A confirmed match blocks the meal.',
  sources: [{ name: 'Allergen mapping: Peanut', url: 'https://example.org/p' }],
});
const PLATE = [item('f1', 'Chicken', 120), item('f2', 'Peanut dressing', 30)];

const fixed = (over: Partial<FixPlate> = {}): FixPlate => ({
  status: 'fixed',
  twin_version: 7,
  catalogue_meal_id: 'm1',
  meal: 'Chicken salad with peanut dressing',
  items: PLATE,
  problems: [FAILED.text],
  checks: [FAILED],
  message: 'Without the peanut dressing, Chicken salad with peanut dressing passes every check.',
  tried: 6,
  changes: [{ name: 'Peanut dressing', from_grams: 30, to_grams: 0 }],
  changed_items: [PLATE[0]],
  changed_totals: totals,
  changed_checks: [check()],
  notes: ['Prepare it without peanut dressing from the start.'],
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  takeMealDraft();
  mockCookOut = undefined;
});

describe('Fix my plate', () => {
  it('shows the old and new plate and hands the changed one to the meal form', async () => {
    mockFix = fixed();
    await render(<FixPlateScreen />);
    expect(screen.getByLabelText('Peanut dressing: left out')).toBeTruthy();
    expect(screen.getByLabelText('Chicken: 120 grams, unchanged')).toBeTruthy();
    expect(screen.getByText(/Checked on version 7/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fix-log'));
    expect(mockPush).toHaveBeenCalledWith('/meals/add');
    const draft = takeMealDraft();
    expect(draft?.by).toBe('Fix my plate');
    expect(draft?.items.map((i) => i.food_id)).toEqual(['f1']);
  });

  it('offers no plate to log when there is no fix', async () => {
    mockFix = fixed({ status: 'not_the_plate', message: 'This is about your record.', changed_items: [], changes: [] });
    await render(<FixPlateScreen />);
    expect(screen.queryByTestId('fix-log')).toBeNull();
    expect(screen.getByText('This is about your record.')).toBeTruthy();
  });
});

describe('Cook with what I have', () => {
  const food = (id: string, name: string, category: string) => ({ food_id: id, name, category, meals: 2 });
  const GRAINS = 'Cereal Grains and Pasta';
  const meal = (id: string, name: string, missing: string | null, reason: string | null = null) => ({
    catalogue_meal_id: id,
    name,
    name_ar: null,
    meal_types: ['lunch'],
    items: PLATE,
    totals,
    missing,
    checks: [check()],
    reason,
  });
  beforeEach(() => {
    mockKitchen = {
      foods: [
        food('f1', 'Lentils, cooked', 'Legumes and Legume Products'),
        food('f2', 'White rice, cooked', GRAINS),
        food('f3', 'Boiled egg', 'Dairy and Egg Products'),
        food('f4', 'Scrambled eggs', 'Dairy and Egg Products'),
        food('f5', 'Butter', 'Dairy and Egg Products'),
        food('f6', 'Peanut butter', 'Legumes and Legume Products'),
      ],
    };
  });

  it('starts from the listed foods, sends the ticks, and remembers without removing', async () => {
    await render(<CookScreen />);
    await fireEvent.press(screen.getByTestId('group-Beans and lentils'));
    expect(screen.getByTestId('food-Lentils').props.accessibilityState).toEqual({ checked: true });
    await fireEvent.changeText(screen.getByTestId('kitchen-search'), 'egg');
    await fireEvent.press(screen.getByTestId('food-Eggs'));
    await fireEvent.press(screen.getByTestId('cook-go'));
    expect(mockCook).toHaveBeenCalledWith(['f1', 'f3', 'f4']); // eggs count however the recipe cooks them
    await fireEvent.press(screen.getByTestId('cook-remember'));
    expect(mockSave).toHaveBeenCalledWith({ preferences: { availability: ['lentils', 'Eggs'] } });
  });

  it('lists ready meals, the one thing to get, and a way to fix a meal that was kept out', async () => {
    mockCookOut = {
      twin_version: 7,
      ready: [meal('a', 'Koshari', null)],
      almost: [meal('b', 'Mujaddara', 'Onion, raw'), meal('c', 'Shorba', 'Onion, raw'), meal('d', 'Ful', 'Lemon')],
      blocked: [meal('e', 'Peanut salad', null, FAILED.text)],
      message: null,
      fix: null,
    };
    await render(<CookScreen />);
    expect(screen.getByText('You can cook 1 meal now')).toBeTruthy();
    expect(screen.getByText('Get onion: 2 more meals')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cook-blocked-open'));
    await fireEvent.press(screen.getByTestId('fix-plate'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/fix', params: { meal: 'e' } });
  });

  it('small rules', () => {
    expect(buyOne([meal('d', 'Ful', 'Lemon'), meal('b', 'x', 'Onion'), meal('c', 'y', 'Onion')])[0].name).toBe('Onion');
    const all = shelves(mockKitchen!.foods);
    expect(shelfGroups(all, 'ric')).toEqual([
      {
        group: 'Rice, pasta and grains',
        shelves: [{ name: 'White rice', group: 'Rice, pasta and grains', ids: ['f2'] }],
      },
    ]);
    expect(listedShelves(all, ['butter', 'rice', 'egg', ''])).toEqual(['Butter', 'White rice', 'Eggs']);
    expect(rememberFoods(['lentils', 'my own bread'], ['Lentils', 'Rice'])).toEqual([
      'lentils',
      'my own bread',
      'Rice',
    ]);
  });
});

describe('the why picture', () => {
  it('walks from the record to the food, the check and its source', async () => {
    await render(<WhyMap checks={[check({ check_type: 'foods_known' }), FAILED]} items={PLATE} twinVersion={7} />);
    expect(screen.getByText('Allergies: failed')).toBeTruthy(); // opens on what did not pass
    expect(screen.getByText('Peanut dressing')).toBeTruthy();
    expect(screen.getByText(/Rule R1/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('step-you'));
    expect(screen.getByText('Peanut. From version 7 of your twin.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('step-source'));
    expect(screen.getByText(/Allergen mapping: Peanut/)).toBeTruthy();
  });

  it('does not show today’s record beside an older version, and says when there is no source', () => {
    const steps = mapSteps(check(), PLATE, 5, null);
    expect(steps[0].detail).toBe('From version 5 of your twin.');
    expect(steps[1].title).toBe('All 2 ingredients');
    expect(steps[3].title).toBe('No outside source');
    expect(firstCheck([check({ check_type: 'twin_version' })])).toBeUndefined();
  });
});

const n = (key: string, value: number | null, complete = true) => ({
  key,
  label: key,
  unit: 'g',
  value,
  complete,
  missing_from: [],
});
const day = (date: string, nutrients: ReturnType<typeof n>[] | null, over: Record<string, unknown> = {}) => ({
  date,
  meals: nutrients ? 1 : 0,
  nutrition: nutrients ? { complete: true, nutrients } : null,
  steps: null,
  sleep_min: null,
  ...over,
});
const target = (key: string, lower: number | null, upper: number | null) => ({ key, label: key, lower, upper });
const week = (days: unknown[]) =>
  ({
    days,
    days_with_meals: 2,
    targets: [target('protein', 46, null), target('sodium', null, 2300)],
  }) as unknown as Progress;
const logged = (...foods: string[]) =>
  ({ items: foods.map((f) => ({ food_id: f, name: f, grams: 10 })) }) as unknown as Meal;

describe('the weekly story', () => {
  it('compares only complete days, and never a day that was not logged', () => {
    const p = week([
      day('2026-12-20', [n('protein', 60), n('sodium', 1000, false)]), // incomplete: not compared
      day('2026-12-21', [n('protein', 50), n('sodium', 1500)]),
      day('2026-12-22', null),
      day('2026-12-23', [n('protein', 20), n('sodium', 1500)]),
    ]);
    expect(closestDay(p)).toEqual({ date: '2026-12-21', met: ['protein', 'sodium'], of: 2 });
    expect(closestDay(week([day('2026-12-22', null)]))).toBeNull();
  });

  it('names a favourite only when a food was logged in two meals', () => {
    expect(favouriteFood([logged('Eggs', 'Bread'), logged('Eggs', 'Eggs')])).toEqual({ name: 'Eggs', meals: 2 });
    expect(favouriteFood([logged('Eggs')])).toBeNull();
  });

  it('lights only the part a card is about', () => {
    const cards = storyCards({
      name: 'Mona Ali',
      start: '2026-12-17',
      end: '2026-12-23',
      progress: week([day('2026-12-21', null, { sleep_min: 400 })]),
      meals: [logged('Egg, whole, cooked'), logged('Egg, whole, cooked')],
      versions: [],
    });
    const lit = (key: string) => cards.find((c) => c.key === key)?.lit;
    expect(cards.find((c) => c.key === 'food')?.big).toBe('Egg');
    expect(lit('food')).toEqual({ head: false, torso: true, arms: false, legs: false, body: false });
    expect(lit('move')).toEqual({ head: true, torso: false, arms: false, legs: false, body: false });
  });

  it('leaves out cards without data', () => {
    const empty = { ...week([]), days_with_meals: 0 } as Progress;
    const cards = storyCards({
      name: null,
      start: '2026-12-17',
      end: '2026-12-23',
      progress: empty,
      meals: [],
      versions: [],
    });
    expect(cards.map((c) => c.key)).toEqual(['cover', 'end']);
    expect(cards[0].text).toBe('No meals were logged this week.');
  });

  it('moves by button and by tapping the sides, and ends at the report', async () => {
    mockProgress = week([day('2026-12-21', null, { steps: 4200 })]);
    mockMeals = [logged('Eggs'), logged('Eggs')];
    mockVersions = [{ version: 9, created_at: new Date().toISOString(), changes: [] }] as unknown as TwinVersion[];
    await render(<StoryScreen />);
    expect(screen.getByText('Mona, this was your week')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('story-next'));
    expect(screen.getByText('Eggs')).toBeTruthy();
    const stage = screen.getByTestId('story-stage');
    await fireEvent(stage, 'layout', { nativeEvent: { layout: { width: 300 } } });
    const tap = async (from: number, to = from) => {
      await fireEvent(stage, 'responderGrant', { nativeEvent: { pageX: from } });
      await fireEvent(stage, 'responderRelease', { nativeEvent: { pageX: to } });
    };
    await tap(250);
    expect(screen.getByText('1 new version')).toBeTruthy();
    await tap(20);
    expect(screen.getByTestId('story-food')).toBeTruthy();
    await tap(250, 100); // a swipe to the left
    await tap(250);
    expect(screen.getByText('4,200 steps')).toBeTruthy();
    expect(screen.getByText(/Sleep was not recorded/)).toBeTruthy();
    await tap(250);
    await fireEvent.press(screen.getByTestId('story-report'));
    expect(mockReplace).toHaveBeenCalledWith('/report');
  });
});

it('the microphone explains the phone’s own dictation and records nothing itself', async () => {
  await render(<AssistantScreen />);
  expect(screen.queryByTestId('talk-hint')).toBeNull();
  await fireEvent.press(screen.getByTestId('chat-talk'));
  expect(screen.getByText(/tap the microphone on your keyboard/)).toBeTruthy();
});
