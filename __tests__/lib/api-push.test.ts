jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn() },
}));

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
}));

jest.mock('@/lib/push', () => ({
  getPushPermissionState: jest.fn(),
  hasAskedPushPermission: jest.fn(),
  markAskedPushPermission: jest.fn(),
  pushSupport: jest.fn(() => ({ supported: true, reason: null })),
  readExpoPushToken: jest.fn(),
  readStoredPushToken: jest.fn(),
  requestPushPermission: jest.fn(),
  setAppBadgeCount: jest.fn(),
  writeStoredPushToken: jest.fn(),
}));

import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import {
  enablePushNotifications,
  maybeAskPushAfterSave,
  refreshPushRegistration,
  registerPushToken,
  syncPushBadge,
  unregisterPushToken,
} from '@/lib/api/push';
import {
  getPushPermissionState,
  hasAskedPushPermission,
  markAskedPushPermission,
  readExpoPushToken,
  readStoredPushToken,
  requestPushPermission,
} from '@/lib/push';

describe('push API', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    jest.clearAllMocks();
    (supabase.rpc as jest.Mock).mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
  });

  it('registers a granted device token', async () => {
    (getPushPermissionState as jest.Mock).mockResolvedValue('granted');
    (readExpoPushToken as jest.Mock).mockResolvedValue('ExponentPushToken[abc]');
    await expect(registerPushToken('user-1')).resolves.toBe('ExponentPushToken[abc]');
    expect(supabase.rpc).toHaveBeenCalledWith('register_push_token', {
      p_token: 'ExponentPushToken[abc]',
      p_platform: 'ios',
    });
  });

  it('asks after the first save and unregisters the stored token', async () => {
    (hasAskedPushPermission as jest.Mock).mockResolvedValue(false);
    (getPushPermissionState as jest.Mock).mockResolvedValue('undetermined');
    (requestPushPermission as jest.Mock).mockResolvedValue('granted');
    (readExpoPushToken as jest.Mock).mockResolvedValue('ExponentPushToken[abc]');
    await maybeAskPushAfterSave('user-1');
    expect(markAskedPushPermission).toHaveBeenCalledWith('user-1');

    (readStoredPushToken as jest.Mock).mockResolvedValue('ExponentPushToken[abc]');
    await unregisterPushToken();
    expect(supabase.rpc).toHaveBeenCalledWith('unregister_push_token', {
      p_token: 'ExponentPushToken[abc]',
    });
    await enablePushNotifications('user-1');
    await refreshPushRegistration('user-1', 'ExponentPushToken[next]');
    await syncPushBadge(2);
  });
});
