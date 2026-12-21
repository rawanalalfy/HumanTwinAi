import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MealPlan, MenuCheck, VitaminK } from '@humantwin/api-client';
import { fireEvent, render, screen } from '@testing-library/react-native';

import MenuCheckScreen from '@/app/menu';
import WeekPlanScreen from '@/app/plan';
import VitaminKScreen from '@/app/vitamin-k';
import { reportText, shoppingGroups, weekRange, type ReportInput } from '@/lib/extras';

const mockPush = jest.fn();
const mockMake = jest.fn();
const mockMenu = jest.fn();
let mockPlan: MealPlan | null = null;
let mockMenuOut: MenuCheck | undefined;
let mockVk: VitaminK | undefined;

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/queries', () => ({ useIdempotencyKey: () => ({ key: 'k', renew: jest.fn() }) }));
jest.mock('@/lib/extras', () => {
  const real = jest.requireActual('@/lib/extras') as object;
  return {
    ...real,
    useLatestPlan: () => ({ data: mockPlan, isLoading: false }),
    useMakePlan: () => ({ mutate: mockMake, isPending: false, error: null, data: undefined }),
    useMenuCheck: () => ({ mutate: mockMenu, isPending: false, error: null, data: mockMenuOut }),
    useVitaminK: () => ({ data: mockVk, isLoading: false, isError: false, refetch: jest.fn() }),
  };
});

const n = (key: string, value: number | null, complete = true) => ({
  key,
  label: key === 'energy_kcal' ? 'Energy' : key,
  unit: key === 'energy_kcal' ? 'kcal' : 'g',
  value,
  complete,
  missing_from: complete ? [] : ['Oil'],
});
const item = (id: string, name: string, grams: number, category: string | null) => ({
  food_id: id,
  name,
  grams,
  fdc_id: '1',
  food_name: name,
  category,
});
const passed = [
  { check_type: 'allergies', result: 'PASSED' as const, text: 'No allergen.' },
  { check_type: 'medicines', result: 'NOT_APPLICABLE' as const, text: 'No medicine.' },
];

function plan(over: Partial<MealPlan> = {}): MealPlan {
  return {
    plan_id: 'p1',
    status: 'done',
    start_date: '2026-12-22',
    days_requested: 1,
    meal_types: ['breakfast', 'lunch'],
    twin_version: 9,
    current_twin_version: 9,
    outdated: false,
    days: [
      {
        date: '2026-12-22',
        nutrients: [n('energy_kcal', 900)],
        slots: [
          {
            meal_type: 'breakfast',
            status: 'RELEASED',
            meal: {
              catalogue_meal_id: 'm1',
              name: 'Ful medames',
              name_ar: null,
              reviewed: false,
              items: [item('f1', 'Fava beans', 150, 'Legumes')],
              nutrients: [n('energy_kcal', 400)],
            },
            checks: passed,
            reasons: ['It is Egyptian food, a cuisine you chose.'],
            message: null,
          },
          {
            meal_type: 'lunch',
            status: 'WITHHELD',
            meal: null,
            checks: [],
            reasons: [],
            message: 'No other catalogue meal passed every check.',
          },
        ],
      },
    ],
    shopping: [item('f1', 'Fava beans', 150, 'Legumes'), item('f2', 'Rice', 1200, 'Grains')].map((r) => ({
      ...r,
      meals: 1,
    })),
    message: '1 meal could not be planned; the reasons are shown.',
    fix: null,
    engine: {},
    created_at: '2026-12-21T10:00:00Z',
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPlan = null;
  mockMenuOut = undefined;
  mockVk = undefined;
});

describe('week plan', () => {
  it('asks for a 7-day plan and shows planned and withheld meals', async () => {
    await render(<WeekPlanScreen />);
    await fireEvent.press(screen.getByTestId('make-plan'));
    expect(mockMake).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ days: 7 }), key: 'k' }),
      expect.anything(),
    );
  });

  it('lists the meals, the checks behind each one, and the shopping list', async () => {
    mockPlan = plan();
    await render(<WeekPlanScreen />);
    expect(screen.getByText('1 of 2 meals planned')).toBeTruthy();
    expect(screen.getByText('Ful medames')).toBeTruthy();
    expect(screen.getByText('No other catalogue meal passed every check.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('slot-breakfast'));
    expect(screen.getByText('Allergies: Passed')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-tab-shopping'));
    expect(screen.getByText('1.2 kg')).toBeTruthy();
    expect(screen.getByText(/cooked weights/)).toBeTruthy();
  });

  it('says when the twin changed after the plan, and what is missing', async () => {
    mockPlan = plan({ outdated: true, current_twin_version: 11 });
    const { unmount } = await render(<WeekPlanScreen />);
    expect(screen.getByTestId('plan-outdated')).toBeTruthy();
    await unmount();
    mockPlan = plan({
      status: 'needs_information',
      fix: 'allergies',
      days: [],
      shopping: [],
      message: 'Add allergies.',
    });
    await render(<WeekPlanScreen />);
    await fireEvent.press(screen.getByText('Add your allergies'));
    expect(mockPush).toHaveBeenCalledWith('/profile/allergies');
  });

  it('groups the shopping list by category', async () => {
    const groups = shoppingGroups(plan().shopping);
    expect(groups.map((g) => g.category)).toEqual(['Legumes', 'Grains']);
  });
});

describe('menu check', () => {
  it('sends the typed menu and puts conflicts first', async () => {
    await render(<MenuCheckScreen />);
    await fireEvent.changeText(screen.getByTestId('menu-text'), 'Koshari\nPeanut salad');
    await fireEvent.press(screen.getByTestId('menu-check'));
    expect(mockMenu).toHaveBeenCalledWith('Koshari\nPeanut salad');
  });

  it('shows each dish with its outcome and never clears one', async () => {
    const chk = (result: 'FAILED' | 'UNRESOLVED', text: string) => ({
      check_type: 'allergies' as const,
      result,
      text,
      rule: null,
      rule_text: null,
      sources: [],
      queries_run: 1,
    });
    mockMenuOut = {
      twin_version: 4,
      note: 'A restaurant recipe is not known: ask the staff.',
      lines: [
        {
          text: 'Koshari',
          matched: ['Koshari'],
          from_catalogue: true,
          outcome: 'ask',
          checks: [chk('UNRESOLVED', 'Ask.')],
          not_recognised: [],
        },
        {
          text: 'Peanut salad',
          matched: ['peanut'],
          from_catalogue: false,
          outcome: 'conflict',
          checks: [chk('FAILED', 'You recorded an allergy to peanut.')],
          not_recognised: [],
        },
      ],
    };
    await render(<MenuCheckScreen />);
    const lines = screen.getAllByTestId(/menu-line-/);
    expect(lines[0].props.testID).toBe('menu-line-conflict');
    expect(screen.getByText('You recorded an allergy to peanut.')).toBeTruthy();
    expect(screen.getAllByText('Ask the staff').length).toBeGreaterThan(0);
    expect(screen.queryByText(/safe/i)).toBeNull();
  });
});

describe('vitamin K', () => {
  const base: VitaminK = {
    applies: true,
    reason: null,
    labels: [
      { medication: 'warfarin', text: 'Eat a consistent amount of vitamin K.', source_url: 'https://dailymed.example' },
    ],
    unit: 'µg',
    level: { high: 24, unit: 'µg', name: 'FDA Daily Value', url: 'https://fda.example' },
    days: [
      { date: '2026-12-20', meals: [], value: null, complete: false, missing_from: [] },
      {
        date: '2026-12-21',
        meals: [
          { meal_id: 'a', meal_type: 'lunch', value: 656, complete: true, top_food: 'Parsley, fresh', high: true },
        ],
        value: 656,
        complete: true,
        missing_from: [],
      },
    ],
    spread: { days_counted: 1, lowest: 656, highest: 656, median: 656 },
  };

  it('quotes the label, shows the days, and names the high meals', async () => {
    mockVk = base;
    await render(<VitaminKScreen />);
    expect(screen.getByText(/Eat a consistent amount of vitamin K/)).toBeTruthy();
    expect(screen.getByTestId('bars-Vitamin K per day')).toBeTruthy();
    expect(screen.getByText(/mostly Parsley/)).toBeTruthy();
    expect(screen.getByText(/never says to change a medicine/)).toBeTruthy();
  });

  it('explains when no label applies', async () => {
    mockVk = { ...base, applies: false, reason: 'No label names vitamin K.', labels: [], days: [] };
    await render(<VitaminKScreen />);
    expect(screen.getByText('No label names vitamin K.')).toBeTruthy();
  });
});

describe('weekly report', () => {
  it('writes unknown as unknown and cites the references', async () => {
    const r: ReportInput = {
      start: '2026-12-15',
      end: '2026-12-21',
      name: 'Rawan',
      version: 12,
      versionsThisWeek: 3,
      daysWithMeals: 4,
      averages: [
        { key: 'energy_kcal', label: 'Energy', unit: 'kcal', average: 1850.4, days_counted: 3, days_left_out: 1 },
        { key: 'fibre', label: 'Fibre', unit: 'g', average: null, days_counted: 0, days_left_out: 4 },
      ],
      targets: [
        { key: 'fibre', label: 'Fibre', lower: 25, upper: null, unit: 'g', source: { name: 'DRI', url: null } },
      ],
      weights: [],
      recommendations: { released: 2, withheld: 1, needs_information: 0 },
      adherence: { followed: 1, partly: 0, declined: 1, unanswered: 0 },
      allergies: 'peanut',
      medicines: ['warfarin'],
    };
    const text = reportText(r);
    expect(text).toContain('Energy: 1850 kcal (3 days, 1 incomplete day left out)');
    expect(text).toContain('Fibre: unknown (0 days, 4 incomplete days left out) · reference 25 g (DRI)');
    expect(text).toContain('Weight: not measured this week');
    expect(text).toContain('Medicines: warfarin');
    expect(text).not.toMatch(/safe/i);
  });

  it('covers the last seven days', async () => {
    expect(weekRange(new Date(2026, 11, 21))).toEqual({ start: '2026-12-15', end: '2026-12-21' });
  });
});
