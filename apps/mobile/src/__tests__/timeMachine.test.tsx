import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { TwinVersion } from '@humantwin/api-client';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// jest.mock calls below are hoisted above these imports by babel-jest.
import TwinTimeMachineScreen from '@/app/twin/history';
import { litParts, partsOfChange } from '@/lib/body/timeline';

jest.mock('expo-gl', () => ({ GLView: () => null })); // no GL in tests: the drawing is checked on the phone
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: () => undefined }));
jest.mock('@/lib/haptics', () => ({ haptic: { choose: jest.fn() } }));
let mockVersions: TwinVersion[] = [];
jest.mock('@/lib/queries', () => ({ useTwinVersions: () => ({ data: mockVersions, isLoading: false }) }));

const change = (section: string, before: unknown = null, after: unknown = null) =>
  ({ section, label: section === 'lifestyle' ? '2026-12-20' : 'x', change: 'added', before, after }) as never;
const version = (n: number, changes: unknown[], reason = 'Change') =>
  ({ version: n, created_at: `2026-12-${10 + n}T10:00:00Z`, reason, changes, sources: [] }) as unknown as TwinVersion;

beforeEach(() => {
  // newest first, as the server sends them
  mockVersions = [
    version(3, [change('labs')], 'Lab result added'),
    version(2, [change('intake')], 'Meal logged'),
    version(1, [change('person')], 'Profile saved'),
  ];
});

describe('time machine mapping', () => {
  it('lights the part each change belongs to', () => {
    expect(partsOfChange(change('intake'))).toEqual(['torso']);
    expect(partsOfChange(change('labs'))).toEqual(['arms']);
    expect(partsOfChange(change('allergies'))).toEqual(['body']);
    expect(partsOfChange(change('medications'))).toEqual(['body']);
  });
  it('splits a daily record into head (sleep, stress) and legs (steps, exercise)', () => {
    expect(partsOfChange(change('lifestyle', null, { sleep_min: '420' }))).toEqual(['head']);
    expect(partsOfChange(change('lifestyle', null, { steps: '8000' }))).toEqual(['legs']);
    expect(partsOfChange(change('lifestyle', { steps: '1' }, { steps: '1', stress: '4' }))).toEqual(['head']);
    expect(litParts(version(1, [change('intake'), change('labs')]))).toEqual({
      head: false,
      torso: true,
      arms: true,
      legs: false,
      body: false,
    });
  });
});

describe('time machine screen', () => {
  it('opens on the current version and steps back and forward', async () => {
    await render(<TwinTimeMachineScreen />);
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 3 · now');
    expect(screen.getByText('Arms · lab results')).toBeTruthy();
    expect(screen.getByLabelText('Next version').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('tm-prev'));
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 2');
    expect(screen.getByText('Stomach · meals')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tm-next'));
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 3 · now');
  });

  it('plays every version from the first to the current one', async () => {
    jest.useFakeTimers();
    await render(<TwinTimeMachineScreen />);
    await fireEvent.press(screen.getByTestId('tm-play'));
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 1');
    await act(async () => jest.advanceTimersByTime(900));
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 2');
    await act(async () => jest.advanceTimersByTime(2000));
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 3 · now');
    expect(screen.getByLabelText('Play every version')).toBeTruthy(); // stopped at the end
    jest.useRealTimers();
  });

  it('moves with the screen reader’s swipe up and down', async () => {
    await render(<TwinTimeMachineScreen />);
    await fireEvent(screen.getByTestId('tm-track'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    expect(screen.getByTestId('tm-version')).toHaveTextContent('Version 2');
  });
});
