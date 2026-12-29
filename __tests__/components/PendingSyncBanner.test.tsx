import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}));

jest.mock('@/lib/api', () => ({
  fetchQueuedScanCount: jest.fn(),
  subscribeScanQueue: jest.fn(() => jest.fn()),
}));

import { PendingSyncBanner } from '@/components/PendingSyncBanner';
import { fetchQueuedScanCount } from '@/lib/api';

describe('PendingSyncBanner', () => {
  it('shows the pending count when receipts are queued', async () => {
    (fetchQueuedScanCount as jest.Mock).mockResolvedValue(2);
    const screen = render(<PendingSyncBanner />);
    expect(await screen.findByTestId('pending-sync-banner')).toBeTruthy();
    expect(screen.getByTestId('pending-sync-count').props.children).toBe(2);
  });

  it('hides when nothing is pending', async () => {
    (fetchQueuedScanCount as jest.Mock).mockResolvedValue(0);
    const screen = render(<PendingSyncBanner />);
    await waitFor(() => {
      expect(screen.queryByTestId('pending-sync-banner')).toBeNull();
    });
  });
});
