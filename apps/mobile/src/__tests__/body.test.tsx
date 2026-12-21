import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Medication, Profile, Progress } from '@humantwin/api-client';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { BodyTwin } from '@/components/BodyTwin';
import { badges, buildParts, type BodyData } from '@/lib/body/parts';
import { localDate } from '@/lib/meals';
import { bodyGeometry } from '@/lib/body/scene';

const mockPush = jest.fn();
let mockProgress: Progress | undefined;
let mockProfile: Profile | undefined;
let mockMeds: Medication[] | undefined;

jest.mock('expo-gl', () => ({ GLView: () => null })); // no GL in tests: the drawing is checked on the phone
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: () => undefined,
}));
jest.mock('@/lib/queries', () => ({
  useProgress: () => ({ data: mockProgress }),
  useProfile: () => ({ data: mockProfile }),
  useMedications: () => ({ data: mockMeds }),
}));

const TODAY = localDate(new Date()); // the component reads the real clock
const day = (date: string, over: Record<string, unknown> = {}) => ({
  date,
  meals: 0,
  nutrition: null,
  energy: null,
  sleep_min: null,
  stress: null,
  steps: null,
  exercise_min: null,
  exercise_km: null,
  exercise_kcal_complete: null,
  exercise_kcal_estimated: null,
  exercise_min_complete: null,
  activity_level: null,
  ...over,
});
const progress = (days: ReturnType<typeof day>[], weights: unknown[] = []) =>
  ({ days, weights }) as unknown as Progress;
const profile = (over: Record<string, unknown> = {}) =>
  ({
    allergies_declared: 'unknown',
    allergies: [],
    labs: [],
    weight: null,
    height_cm: null,
    twin: { current_version: 3 },
    ...over,
  }) as unknown as Profile;

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress = progress([day(TODAY)]);
  mockProfile = profile();
  mockMeds = [];
});

describe('what each body part shows', () => {
  const data = (over: Partial<BodyData>): BodyData => ({ today: TODAY, ...over });

  it('says "not recorded" and stays grey when there is nothing, never zero', () => {
    const p = buildParts(data({ progress: progress([day(TODAY)]), profile: profile() }));
    for (const part of Object.values(p)) expect(part.recorded).toBe(false);
    expect(p.head.lines).toEqual(['Sleep: not recorded this week', 'Stress: not recorded this week']);
    expect(p.legs.lines.join(' ')).toContain('Steps: not recorded');
    expect(p.torso.lines[0]).toMatch(/nutrients are unknown/);
    expect(p.arms.lines).toEqual(['No lab results entered']);
    expect(p.body.lines[0]).toBe('Weight: not recorded');
    expect(JSON.stringify(p)).not.toMatch(/\b0 (min|steps|kcal)/);
  });

  it('shows the newest record of the week with its day', () => {
    const p = buildParts(
      data({
        progress: progress(
          [
            day('2000-01-01', { sleep_min: 400, steps: 5000 }),
            day('2000-01-02', { sleep_min: 450, stress: 4 }),
            day(TODAY, { steps: 8123, exercise_min: 30 }),
          ],
          [{ local_date: '2000-01-02', value_kg: 70.5 }],
        ),
        profile: profile({ height_cm: 170 }),
      }),
    );
    expect(p.head.recorded).toBe(true);
    expect(p.head.lines).toEqual(['Sleep: 7 h 30 min (2000-01-02)', 'Stress: 4 of 10 (2000-01-02)']);
    expect(p.legs.lines).toEqual(['Steps: 8,123 (today)', 'Exercise: 30 min (today)']);
    expect(p.body.lines.slice(0, 2)).toEqual(['Weight: 70.5 kg (2000-01-02)', 'Height: 170 cm']);
  });

  it("shows today's meals and lab results as written", () => {
    const p = buildParts(
      data({
        progress: progress([day(TODAY, { meals: 2, nutrition: { nutrients: [] } })]),
        profile: profile({
          labs: [
            { test_name: 'HbA1c', value: 5.4, unit: '%', test_date: '2026-11-01' },
            { test_name: 'LDL', value: 120, unit: 'mg/dL', test_date: '2026-12-01' },
          ],
        }),
      }),
    );
    expect(p.torso.lines[0]).toBe('2 meals logged today');
    expect(p.arms.lines).toEqual(['LDL: 120 mg/dL (2026-12-01)', 'HbA1c: 5.4 % (2026-11-01)']);
  });

  it('a blank allergy answer is "not answered", not "none"', () => {
    expect(badges(data({ profile: profile() })).allergies).toBe('Allergies: not answered');
    expect(badges(data({ profile: profile({ allergies_declared: 'none' }) })).allergies).toBe('Allergies: none');
    expect(
      badges(data({ profile: profile({ allergies_declared: 'declared', allergies: [{ allergen: 'sesame' }] }) }))
        .allergies,
    ).toBe('Allergies: sesame');
    expect(badges(data({ medications: [{ active: true } as Medication] })).medicines).toBe('Medicines: 1');
    expect(badges(data({})).medicines).toBeNull();
  });
});

describe('the generated body', () => {
  it('is one closed surface with every vertex labelled with a part', () => {
    const g = bodyGeometry();
    const parts = g.getAttribute('aPart');
    const seen = new Set<number>();
    for (let i = 0; i < parts.count; i++) seen.add(parts.getX(i));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.max.y - box.min.y).toBeGreaterThan(1.7); // about 1.78 m tall, feet on the floor
    expect(box.min.y).toBeGreaterThanOrEqual(0);
    expect(Math.abs(box.max.x + box.min.x)).toBeLessThan(0.01); // the same on both sides
  });
});

describe('the body on screen', () => {
  it('opens a part from its button and links to where to add records', async () => {
    mockProgress = progress([day(TODAY, { sleep_min: 420 })]);
    await render(<BodyTwin />);
    expect(screen.getByTestId('body-legend')).toBeTruthy();
    expect(screen.getByLabelText('Head: has records')).toBeTruthy();
    expect(screen.getByLabelText('Legs: not recorded')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('part-head'));
    expect(screen.getByTestId('part-info-head')).toBeTruthy();
    expect(screen.getByText('Sleep: 7 h (today)')).toBeTruthy();
    await fireEvent.press(screen.getByText('Add a record'));
    expect(mockPush).toHaveBeenCalledWith('/records/add');
    await fireEvent.press(screen.getByTestId('part-legs'));
    expect(screen.getByText('Not recorded')).toBeTruthy();
  });

  it('shows allergies and medicines beside the body', async () => {
    mockProfile = profile({ allergies_declared: 'declared', allergies: [{ allergen: 'peanut' }] });
    await render(<BodyTwin />);
    await fireEvent.press(screen.getByText('Allergies: peanut'));
    expect(mockPush).toHaveBeenCalledWith('/profile/allergies');
    expect(screen.getByText('Medicines: none recorded')).toBeTruthy();
  });
});
