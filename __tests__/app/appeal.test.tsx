import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({ targetType: 'review', targetId: 'rev-1' }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/lib/api', () => ({
  fetchOwnAppeals: jest.fn(),
  submitContentAppeal: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import AppealScreen from '@/app/(tabs)/appeal';
import { fetchOwnAppeals, submitContentAppeal } from '@/lib/api';

describe('appeal screen', () => {
  it('sends one appeal for a hidden review', async () => {
    (fetchOwnAppeals as jest.Mock).mockResolvedValue([]);
    (submitContentAppeal as jest.Mock).mockResolvedValue({
      id: 'ap1',
      status: 'open',
    });

    const screen = render(<AppealScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('appeal-reason')).toBeTruthy();
    });
    fireEvent.changeText(screen.getByTestId('appeal-reason'), 'This was a real lunch visit.');
    fireEvent.press(screen.getByTestId('appeal-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('appeal-existing').props.children).toBe(
        'Your appeal is waiting for review.',
      );
    });
    expect(submitContentAppeal).toHaveBeenCalledWith({
      targetType: 'review',
      targetId: 'rev-1',
      reason: 'This was a real lunch visit.',
    });
  });
});
