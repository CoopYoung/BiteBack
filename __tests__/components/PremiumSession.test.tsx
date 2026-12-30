import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

const mockRefreshUser = jest.fn().mockResolvedValue(undefined);

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', is_premium: false },
    refreshUser: mockRefreshUser,
  }),
}));

jest.mock('@/lib/api', () => ({
  isDemoMode: () => false,
  configurePurchases: jest.fn().mockResolvedValue(true),
  clientHasPremiumEntitlement: jest.fn().mockResolvedValue(true),
  syncPremium: jest.fn().mockResolvedValue({ isPremium: true, expiresAt: null }),
}));

import { PremiumSession } from '@/components/PremiumSession';
import { syncPremium } from '@/lib/api';

describe('PremiumSession', () => {
  it('syncs when the store entitlement disagrees with the profile flag', async () => {
    render(<PremiumSession />);
    await waitFor(() => {
      expect(syncPremium).toHaveBeenCalled();
      expect(mockRefreshUser).toHaveBeenCalled();
    });
  });
});
