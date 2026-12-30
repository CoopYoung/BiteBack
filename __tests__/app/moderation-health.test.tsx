import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/lib/api', () => ({
  fetchIsModerator: jest.fn(),
  fetchOpsHealth: jest.fn(),
}));

import ModerationHealthScreen from '@/app/(tabs)/moderation-health';
import { fetchIsModerator, fetchOpsHealth } from '@/lib/api';

const sample = {
  days: 7 as const,
  errors_by_day: [{ day: '2026-12-29', count: 4 }],
  top_errors: [{ fingerprint: 'demo-network', message: 'Network request failed', count: 14 }],
  scans_by_day: [
    {
      day: '2026-12-29',
      fresh_scans: 18,
      cached_scans: 6,
      refunded_scans: 1,
      users_at_limit: 2,
    },
  ],
  global_scans_today: 412,
  global_scan_cap: 2000,
  open_reports: 3,
  pending_appeals: 1,
  pending_score_flags: 1,
  auto_hidden_items: 4,
  exports_by_day: [{ day: '2026-12-29', count: 2 }],
  last_cleanup_app_errors: '2026-12-28T03:00:00.000Z',
  last_cleanup_read_notifications: '2026-12-28T03:15:00.000Z',
  last_refresh_bitter_scores: '2026-12-29T12:00:00.000Z',
  score_refresh_dirty_cities: 0,
  score_refresh_stale: false,
  scan_prompt_tokens: 1200,
  scan_completion_tokens: 180,
  scan_total_tokens: 1380,
  estimated_scan_cost_usd: 0.0108,
  precheck_passed: 11,
  precheck_warned: 4,
  precheck_overridden: 1,
  precheck_retaken: 3,
};

describe('moderation health screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (fetchIsModerator as jest.Mock).mockReset();
    (fetchOpsHealth as jest.Mock).mockReset();
    (fetchIsModerator as jest.Mock).mockResolvedValue(true);
    (fetchOpsHealth as jest.Mock).mockResolvedValue(sample);
  });

  it('shows period switch, tiles, bars, and queue navigation', async () => {
    const screen = render(<ModerationHealthScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('ops-health-list')).toBeTruthy();
    });
    expect(screen.getByTestId('ops-health-period-7d')).toBeTruthy();
    expect(screen.getByText('412 of 2000')).toBeTruthy();
    expect(screen.getByTestId('ops-health-precheck')).toBeTruthy();
    expect(screen.getByText('Retakes saved')).toBeTruthy();
    expect(screen.getByTestId('ops-health-errors-2026-12-29')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ops-health-queue-appeals'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/moderation-appeals');
    fireEvent.press(screen.getByTestId('ops-health-period-24h'));
    await waitFor(() => {
      expect(fetchOpsHealth).toHaveBeenCalledWith(1);
    });
  });

  it('denies a diner who is not a moderator', async () => {
    (fetchIsModerator as jest.Mock).mockResolvedValue(false);
    const screen = render(<ModerationHealthScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('ops-health-error')).toBeTruthy();
    });
    expect(screen.getByText('Moderator access required')).toBeTruthy();
    expect(fetchOpsHealth).not.toHaveBeenCalled();
  });

  it('shows retry when the health read fails', async () => {
    (fetchOpsHealth as jest.Mock).mockRejectedValueOnce(new Error('network'));
    const screen = render(<ModerationHealthScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('ops-health-retry')).toBeTruthy();
    });
    (fetchOpsHealth as jest.Mock).mockResolvedValueOnce(sample);
    fireEvent.press(screen.getByTestId('ops-health-retry'));
    await waitFor(() => {
      expect(screen.getByTestId('ops-health-list')).toBeTruthy();
    });
  });
  it('ignores an older response after the period changes', async () => {
    let resolveOld!: (value: typeof sample) => void;
    const oldRequest = new Promise<typeof sample>((resolve) => {
      resolveOld = resolve;
    });
    (fetchOpsHealth as jest.Mock).mockImplementation((days: number) => {
      if (days === 7) return oldRequest;
      return Promise.resolve({
        ...sample,
        days: 1,
        global_scans_today: 99,
      });
    });

    const screen = render(<ModerationHealthScreen />);
    await waitFor(() => {
      expect(fetchOpsHealth).toHaveBeenCalledWith(7);
    });
    fireEvent.press(screen.getByTestId('ops-health-period-30d'));
    await waitFor(() => {
      expect(screen.getByText('99 of 2000')).toBeTruthy();
    });

    await act(async () => {
      resolveOld(sample);
      await oldRequest;
    });
    expect(screen.getByText('99 of 2000')).toBeTruthy();
    expect(screen.queryByText('412 of 2000')).toBeNull();
  });
});
