import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Chat, Recommendation, Sharing } from '@humantwin/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import AssistantScreen from '@/app/assistant';
import SharingScreen from '@/app/sharing';
import { ReviewNote } from '@/components/recommendation';
import { takeMealDraft } from '@/lib/draft';

const mockPush = jest.fn();
const mockAsk = jest.fn<(text: string) => Promise<Chat>>();
const mockAdd = jest.fn(async (_v: unknown) => ({ twin_version: 4, records: [] }));
const mockInvite = jest.fn();
const mockEnd = jest.fn();
let mockSharing: Sharing | undefined;

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/assistant', () => {
  const real = jest.requireActual<typeof import('@/lib/assistant')>('@/lib/assistant');
  return { ...real, askAssistant: (t: string) => mockAsk(t) };
});
jest.mock('@/lib/queries', () => ({
  useAddRecords: () => ({ mutateAsync: mockAdd, isPending: false, error: null }),
  useIdempotencyKey: () => ({ key: 'k', renew: jest.fn() }),
  useExercises: () => ({ data: [{ key: 'walking', label: 'Walking' }] }),
}));
jest.mock('@/lib/sharing', () => {
  const real = jest.requireActual<typeof import('@/lib/sharing')>('@/lib/sharing');
  const m = (fn: () => jest.Mock) => () => ({
    mutate: (...a: unknown[]) => fn()(...a),
    isPending: false,
    error: null,
  });
  return {
    ...real,
    useSharing: () => ({ data: mockSharing, error: null }),
    useInvite: m(() => mockInvite),
    useCancelInvite: m(() => jest.fn()),
    useChangeScopes: m(() => jest.fn()),
    useEndSharing: m(() => mockEnd),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSharing = { active: [], ended: [], invites: [] };
});

const chat = (over: Partial<Chat>): Chat => ({
  language: 'en',
  kind: 'not_understood',
  text: '',
  records: [],
  foods: [],
  not_recognised: [],
  meal_type: null,
  checks: [],
  twin_version: null,
  link: null,
  read_by: 'rules',
  ...over,
});

async function ask(text: string) {
  await fireEvent.changeText(screen.getByTestId('chat-text'), text);
  await fireEvent.press(screen.getByTestId('chat-send'));
}

describe('assistant', () => {
  it('shows the check results for a food question and no verdict', async () => {
    mockAsk.mockResolvedValue(
      chat({
        kind: 'food_check',
        text: 'Tahini conflicts with your record.',
        twin_version: 3,
        checks: [
          {
            check_type: 'allergies',
            result: 'FAILED',
            rule: 'R1',
            text: 'Tahini is linked to your recorded Sesame allergy.',
            rule_text: null,
            sources: [],
            queries_run: 1,
          },
        ],
      }),
    );
    await render(<AssistantScreen />);
    await ask('Can I eat tahini?');
    expect(mockAsk).toHaveBeenCalledWith('Can I eat tahini?');
    expect(screen.getByText('Checked on version 3 of your twin')).toBeTruthy();
    expect(screen.getByTestId('checks')).toBeTruthy();
    expect(screen.queryByText(/\bsafe\b/i)).toBeNull();
  });

  it('saves proposed records only when Save is pressed', async () => {
    const records = [{ record_type: 'sleep', minutes: 360, at: '2026-12-20T08:00:00Z' }] as Chat['records'];
    mockAsk.mockResolvedValue(chat({ kind: 'records', text: 'Is this right?', records }));
    await render(<AssistantScreen />);
    await ask('I slept 6 hours');
    expect(mockAdd).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('chat-save'));
    expect(mockAdd).toHaveBeenCalledWith({ records, key: 'k' });
    expect(screen.getByTestId('saved-note')).toBeTruthy();
  });

  it('opens the meal form with the foods and leaves unknown grams for the person', async () => {
    mockAsk.mockResolvedValue(
      chat({
        kind: 'meal',
        link: 'meal',
        meal_type: 'breakfast',
        text: 'I found these foods.',
        foods: [
          { said: 'فول', food_id: 'f1', name: 'Broadbeans', grams: null, from_recipe: false },
          { said: 'rice', food_id: 'f2', name: 'Rice', grams: 150, from_recipe: false },
        ],
      }),
    );
    await render(<AssistantScreen />);
    await ask('فطرت فول ورز ١٥٠ جرام');
    expect(screen.getByText(/grams: enter them/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chat-meal'));
    expect(mockPush).toHaveBeenCalledWith('/meals/add');
    const draft = takeMealDraft();
    expect(draft?.meal_type).toBe('breakfast');
    expect(draft?.items.map((i) => [i.food_id, i.grams])).toEqual([
      ['f1', 0],
      ['f2', 150],
    ]);
    expect(takeMealDraft()).toBeNull(); // used once
  });

  it('shows an emergency answer in its own colour, with nothing to save', async () => {
    mockAsk.mockResolvedValue(chat({ kind: 'emergency', text: 'This can be an emergency. Call an ambulance now.' }));
    await render(<AssistantScreen />);
    await ask('my throat is swelling');
    expect(screen.getByTestId('answer-emergency')).toBeTruthy();
    expect(screen.queryByTestId('chat-save')).toBeNull();
  });

  it('sends a suggestion request to the Suggest tab with the meal type', async () => {
    mockAsk.mockResolvedValue(chat({ kind: 'suggest', text: 'I can look for a meal.', meal_type: 'dinner' }));
    await render(<AssistantScreen />);
    await ask('What should I eat for dinner?');
    await fireEvent.press(screen.getByTestId('chat-suggest'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/suggest', params: { meal_type: 'dinner' } });
  });
});

describe('sharing', () => {
  it('needs an email address and at least one part before making a code', async () => {
    await render(<SharingScreen />);
    await fireEvent.press(screen.getByTestId('invite-send'));
    expect(mockInvite).not.toHaveBeenCalled();
    expect(screen.getByText('Choose at least one part.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('invite-email'), 'mona@clinic.example');
    await fireEvent.press(screen.getByTestId('scope-meals'));
    await fireEvent.press(screen.getByTestId('invite-send'));
    expect(mockInvite.mock.calls[0][0]).toEqual({ email: 'mona@clinic.example', scopes: ['meals'], idem: 'k' });
  });

  it('shows the code and says that no email is sent', async () => {
    mockSharing = {
      active: [],
      ended: [],
      invites: [
        {
          invite_id: 'i',
          email: 'mona@clinic.example',
          code: 'ABCDE-FGHJK',
          scopes: ['meals'],
          expires_at: '2026-12-27T10:00:00Z',
        },
      ],
    };
    await render(<SharingScreen />);
    expect(screen.getByTestId('invite-code').props.children).toBe('ABCDE-FGHJK');
    expect(screen.getByText(/No email is sent/)).toBeTruthy();
  });

  it('asks before ending the sharing', async () => {
    mockSharing = {
      active: [
        {
          permission_id: 'p',
          dietitian_name: 'Dr. Mona',
          dietitian_email: 'mona@clinic.example',
          license_number: 'EG-1',
          scopes: ['meals', 'profile'],
          granted_at: '2026-12-20T10:00:00Z',
          revoked_at: null,
          active: true,
        },
      ],
      ended: [],
      invites: [],
    };
    await render(<SharingScreen />);
    expect(screen.queryByTestId('invite-form')).toBeNull();
    expect(screen.getByText(/not verify/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('end'));
    expect(mockEnd).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('end-confirm'));
    await waitFor(() => expect(mockEnd).toHaveBeenCalledWith('p'));
  });
});

describe('review', () => {
  it('says a meal was proposed, not changed, when none had passed', async () => {
    const rec = {
      meal: null,
      review: {
        decision: 'revise',
        reason: 'Try this',
        reviewer_name: 'Dr. Mona',
        reviewer_license: null,
        reviewed_at: '2026-12-20T10:00:00Z',
        revised_recommendation_id: 'n',
      },
    } as unknown as Recommendation;
    await render(<ReviewNote rec={rec} />);
    expect(screen.getByText('Meal proposed by Dr. Mona')).toBeTruthy();
    expect(screen.getByText(/Their meal passed the same checks/)).toBeTruthy();
  });

  it('shows who decided, why, when, and that the licence is not verified', async () => {
    const rec = {
      review: {
        decision: 'reject',
        reason: 'Too much bread for you',
        reviewer_name: 'Dr. Mona',
        reviewer_license: 'EG-1',
        reviewed_at: '2026-12-20T10:00:00Z',
        revised_recommendation_id: null,
      },
    } as unknown as Recommendation;
    await render(<ReviewNote rec={rec} />);
    expect(screen.getByText('Rejected by Dr. Mona')).toBeTruthy();
    expect(screen.getByText('“Too much bread for you”')).toBeTruthy();
    expect(screen.getByText(/not verified/)).toBeTruthy();
    expect(screen.getByText(/will not be suggested to you again/)).toBeTruthy();
  });
});
