import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { syncOwnTimeZone } from '@/lib/api';
import { deviceTimeZone } from '@/lib/localDay';
import type { User } from '@/types';

const zone = deviceTimeZone() ?? 'UTC';

const profile: User = {
  id: 'u1',
  username: 'ada',
  display_name: 'Ada',
  total_scans: 0,
  best_value_score: 0,
  is_premium: false,
  time_zone: null,
  created_at: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  resetSupabaseMocks();
  mockSupabase.from.mockClear();
  delete process.env.EXPO_PUBLIC_DEMO;
});

describe('syncOwnTimeZone', () => {
  it('writes the device zone when the profile has a different value', async () => {
    const eq = jest.fn().mockResolvedValue({ error: null });
    const update = jest.fn().mockReturnValue({ eq });
    mockSupabase.from.mockReturnValue({ update });

    await expect(syncOwnTimeZone(profile)).resolves.toEqual({
      ...profile,
      time_zone: zone,
    });
    expect(mockSupabase.from).toHaveBeenCalledWith('users');
    expect(update).toHaveBeenCalledWith({ time_zone: zone });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
  });

  it('does not write when the stored zone already matches', async () => {
    await expect(syncOwnTimeZone({ ...profile, time_zone: zone })).resolves.toEqual({
      ...profile,
      time_zone: zone,
    });
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('keeps the previous profile when the write fails', async () => {
    mockSupabase.from.mockReturnValue({
      update: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: { message: 'offline' } }),
      }),
    });

    await expect(syncOwnTimeZone(profile)).resolves.toEqual(profile);
  });
});
