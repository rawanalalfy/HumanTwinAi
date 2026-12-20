import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import DeleteAccountScreen from '@/app/delete-account';
import PrivacyScreen from '@/app/privacy';
import { PRIVACY } from '@/lib/privacy';

const mockPush = jest.fn();
const mockDelete = jest.fn<(password: string) => Promise<void>>();

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ deleteAccount: (p: string) => mockDelete(p) }) }));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('privacy notice', () => {
  it('says how records are kept, shared and deleted, and never calls anything safe', async () => {
    await render(<PrivacyScreen />);
    for (const s of PRIVACY) expect(screen.getByText(s.title)).toBeTruthy();
    const all = PRIVACY.flatMap((s) => s.lines).join(' ');
    expect(all).toMatch(/dietitian/);
    expect(all).toMatch(/no backups/);
    expect(all).toMatch(/24 hours/);
    expect(all).not.toMatch(/\bsafe\b/i);
  });
});

describe('delete my account', () => {
  const fill = async (password: string, typed: string) => {
    await fireEvent.changeText(screen.getByTestId('delete-password'), password);
    await fireEvent.changeText(screen.getByTestId('delete-confirm'), typed);
  };

  it('needs the password and the word DELETE before it does anything', async () => {
    await render(<DeleteAccountScreen />);
    await fill('secret password', 'delete me');
    await fireEvent.press(screen.getByTestId('delete-account'));
    expect(mockDelete).not.toHaveBeenCalled();
    await fill('secret password', 'DELETE');
    await fireEvent.press(screen.getByTestId('delete-account'));
    expect(mockDelete).toHaveBeenCalledWith('secret password');
  });

  it('keeps what was typed and says so when the network fails (NFR02)', async () => {
    mockDelete.mockRejectedValue(new Error('Network request failed'));
    await render(<DeleteAccountScreen />);
    await fill('secret password', 'DELETE');
    await fireEvent.press(screen.getByTestId('delete-account'));
    expect(await screen.findByText('Network request failed')).toBeTruthy();
    expect(screen.getByTestId('delete-password').props.value).toBe('secret password');
    expect(screen.getByTestId('delete-confirm').props.value).toBe('DELETE');
    mockDelete.mockResolvedValue(undefined);
    await fireEvent.press(screen.getByTestId('delete-account')); // retry with the same input
    expect(mockDelete).toHaveBeenCalledTimes(2);
  });
});
