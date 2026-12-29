import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

let mockUser: { id: string; onboarded_at: string | null; city: string | null } = {
  id: 'user-1',
  onboarded_at: null,
  city: null,
};
const mockRefresh = jest.fn(async () => undefined);
const mockPush = jest.fn();

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, refreshUser: mockRefresh }),
}));
jest.mock('@/lib/api', () => ({
  markOnboarded: jest.fn(),
  updateUserProfile: jest.fn(),
}));
jest.mock('@/lib/alert', () => ({ showAlert: jest.fn() }));
jest.mock('lucide-react-native', () => ({
  Camera: () => null,
  Scale: () => null,
  Compass: () => null,
  ThumbsUp: () => null,
}));

import { OnboardingGate } from '@/components/OnboardingGate';
import { markOnboarded, updateUserProfile } from '@/lib/api';
import { skipOnboardingFlag } from '@/lib/onboarding';
import { recordNetworkFailure, recordNetworkSuccess, resetConnectivityForTests } from '@/lib/connectivity';
import { showAlert } from '@/lib/alert';

const stored = new Map<string, string>();

describe('OnboardingGate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stored.clear();
    resetConnectivityForTests();
    mockUser = { id: 'user-1', onboarded_at: null, city: null };
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => stored.get(key) ?? null);
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async (key: string, value: string) => {
      stored.set(key, value);
    });
    (markOnboarded as jest.Mock).mockResolvedValue('2026-12-29T12:00:00.000Z');
    (updateUserProfile as jest.Mock).mockResolvedValue({});
  });

  afterEach(() => {
    (AsyncStorage.getItem as jest.Mock).mockReset().mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockReset().mockResolvedValue(undefined);
  });

  it('dismisses offline and retries when the connection returns', async () => {
    (markOnboarded as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const screen = render(<OnboardingGate><></></OnboardingGate>);
    await waitFor(() => expect(screen.getByTestId('onboarding-flow')).toBeTruthy());

    fireEvent.press(screen.getByTestId('onboarding-skip'));
    await waitFor(() => expect(markOnboarded).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('onboarding-flow')).toBeNull();
    expect(stored.get('onboarding:completed:user-1')).toBe('1');

    screen.unmount();
    (markOnboarded as jest.Mock).mockRejectedValueOnce(new Error('still offline'));
    const again = render(<OnboardingGate><></></OnboardingGate>);
    await waitFor(() => expect(markOnboarded).toHaveBeenCalledTimes(2));
    expect(again.queryByTestId('onboarding-flow')).toBeNull();

    await act(async () => {
      recordNetworkFailure(new TypeError('Failed to fetch'));
      recordNetworkFailure(new TypeError('Failed to fetch'));
      recordNetworkSuccess();
    });
    await waitFor(() => expect(markOnboarded).toHaveBeenCalledTimes(3));
    expect(markOnboarded).toHaveBeenLastCalledWith('user-1');
  });

  it('does not show onboarding to an existing onboarded diner', async () => {
    mockUser = { ...mockUser, onboarded_at: '2026-12-01T00:00:00.000Z' };
    const screen = render(<OnboardingGate><></></OnboardingGate>);
    await act(async () => undefined);
    expect(screen.queryByTestId('onboarding-flow')).toBeNull();
    expect(markOnboarded).not.toHaveBeenCalled();
  });

  it('leaves onboarding immediately when finishing offline', async () => {
    let finishLocation: (value: unknown) => void = () => undefined;
    (updateUserProfile as jest.Mock).mockImplementation(
      () => new Promise((resolve) => { finishLocation = resolve; }),
    );
    (markOnboarded as jest.Mock).mockRejectedValue(new Error('offline'));
    const screen = render(<OnboardingGate><></></OnboardingGate>);
    await waitFor(() => expect(screen.getByTestId('onboarding-flow')).toBeTruthy());
    for (let i = 0; i < 3; i += 1) fireEvent.press(screen.getByTestId('onboarding-next'));
    fireEvent.changeText(screen.getByTestId('onboarding-city'), 'Austin');
    fireEvent.press(screen.getByTestId('onboarding-scan'));

    await waitFor(() => expect(screen.queryByTestId('onboarding-flow')).toBeNull());
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/scan');
    expect(updateUserProfile).toHaveBeenCalledWith('user-1', { city: 'Austin' });
    await act(async () => { finishLocation({}); });
  });

  it('tells the diner when the location could not be saved', async () => {
    (updateUserProfile as jest.Mock).mockRejectedValue(new Error('offline'));
    const screen = render(<OnboardingGate><></></OnboardingGate>);
    await waitFor(() => expect(screen.getByTestId('onboarding-flow')).toBeTruthy());
    for (let i = 0; i < 3; i += 1) fireEvent.press(screen.getByTestId('onboarding-next'));
    fireEvent.changeText(screen.getByTestId('onboarding-city'), 'Austin');
    fireEvent.press(screen.getByTestId('onboarding-finish'));
    await waitFor(() => expect(showAlert).toHaveBeenCalled());
    expect(screen.queryByTestId('onboarding-flow')).toBeNull();
  });

  it('ignores the test skip flag outside demo mode', () => {
    const oldSkip = process.env.EXPO_PUBLIC_SKIP_ONBOARDING;
    const oldDemo = process.env.EXPO_PUBLIC_DEMO;
    try {
      process.env.EXPO_PUBLIC_SKIP_ONBOARDING = '1';
      delete process.env.EXPO_PUBLIC_DEMO;
      expect(skipOnboardingFlag()).toBe(false);
      process.env.EXPO_PUBLIC_DEMO = '1';
      expect(skipOnboardingFlag()).toBe(true);
    } finally {
      if (oldSkip === undefined) delete process.env.EXPO_PUBLIC_SKIP_ONBOARDING;
      else process.env.EXPO_PUBLIC_SKIP_ONBOARDING = oldSkip;
      if (oldDemo === undefined) delete process.env.EXPO_PUBLIC_DEMO;
      else process.env.EXPO_PUBLIC_DEMO = oldDemo;
    }
  });
});
