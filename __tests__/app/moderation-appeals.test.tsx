import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/lib/api', () => ({
  fetchIsModerator: jest.fn(),
  fetchOpenAppealQueue: jest.fn(),
  decideContentAppeal: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import ModerationAppealsScreen from '@/app/(tabs)/moderation-appeals';
import { decideContentAppeal, fetchIsModerator, fetchOpenAppealQueue } from '@/lib/api';

const appeal = {
  id: 'ap1',
  author_id: 'u1',
  target_type: 'review' as const,
  target_id: 'r1',
  reason: 'This was a real lunch',
  created_at: '2026-12-29T00:00:00.000Z',
  preview: 'Crowd Kitchen',
  report_count: 1,
  reports: [],
  hidden: true,
};

describe('moderation appeals screen', () => {
  beforeEach(() => {
    (fetchIsModerator as jest.Mock).mockResolvedValue(true);
    (fetchOpenAppealQueue as jest.Mock).mockReset();
    (decideContentAppeal as jest.Mock).mockReset();
  });

  it('shows a mapped error and retry when a decision fails', async () => {
    (fetchOpenAppealQueue as jest.Mock).mockResolvedValue([appeal]);
    (decideContentAppeal as jest.Mock).mockRejectedValue({
      message: 'JWT expired',
      code: 'PGRST301',
    });

    const screen = render(<ModerationAppealsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('appeal-restore')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('appeal-restore'));
    await waitFor(() => {
      expect(screen.getByTestId('appeals-action-error').props.children).toBe('Please sign in again.');
    });
    expect(screen.queryByText('JWT expired')).toBeNull();
    expect(screen.getByTestId('appeals-action-retry')).toBeTruthy();
  });

  it('keeps loaded appeals and retries when loading more fails', async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...appeal,
      id: `ap${index}`,
    }));
    (fetchOpenAppealQueue as jest.Mock)
      .mockResolvedValueOnce(firstPage)
      .mockRejectedValueOnce(new Error('Failed to fetch'));

    const screen = render(<ModerationAppealsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('appeals-load-more')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('appeals-load-more'));
    await waitFor(() => {
      expect(screen.getByTestId('appeals-action-error').props.children).toBe(
        'You appear to be offline. Check your connection and try again.',
      );
    });
    expect(screen.getByTestId('appeal-row-ap0')).toBeTruthy();
    (fetchOpenAppealQueue as jest.Mock).mockResolvedValueOnce([]);
    fireEvent.press(screen.getByTestId('appeals-action-retry'));
    await waitFor(() => {
      expect(fetchOpenAppealQueue).toHaveBeenCalledTimes(3);
    });
  });
});
