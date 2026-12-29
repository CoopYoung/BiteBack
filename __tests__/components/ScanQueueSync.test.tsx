import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

const mockSync = jest.fn();
const mockSetUser = jest.fn();

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}));

jest.mock('@/lib/api', () => ({
  setActiveScanQueueUser: (...args: unknown[]) => mockSetUser(...args),
  syncQueuedScans: (...args: unknown[]) => mockSync(...args),
}));

jest.mock('@/lib/connectivity', () => ({
  subscribeConnectivity: jest.fn(() => jest.fn()),
}));

import { ScanQueueSync } from '@/components/ScanQueueSync';

describe('ScanQueueSync', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSync.mockReset();
    mockSetUser.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not poll every second when remaining entries are waiting', async () => {
    mockSync.mockResolvedValue({
      synced: [],
      pendingDuplicates: [],
      remaining: 1,
      nextRetryAt: null,
    });
    render(<ScanQueueSync />);
    await waitFor(() => {
      expect(mockSync).toHaveBeenCalledTimes(1);
    });
    jest.advanceTimersByTime(5000);
    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it('schedules the next run for the earliest backoff time', async () => {
    const nextRetryAt = Date.now() + 4000;
    mockSync.mockResolvedValue({
      synced: [],
      pendingDuplicates: [],
      remaining: 1,
      nextRetryAt,
    });
    render(<ScanQueueSync />);
    await waitFor(() => {
      expect(mockSync).toHaveBeenCalledTimes(1);
    });
    jest.advanceTimersByTime(3999);
    expect(mockSync).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(2);
    await waitFor(() => {
      expect(mockSync).toHaveBeenCalledTimes(2);
    });
  });
});
