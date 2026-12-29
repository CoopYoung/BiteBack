import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { deleteOwnAccount, markOnboarded } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('deleteOwnAccount', () => {
  it('calls the delete_own_account database function', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });

    await expect(deleteOwnAccount()).resolves.toBeUndefined();
    expect(mockSupabase.rpc).toHaveBeenCalledWith('delete_own_account');
  });

  it('throws when the database function rejects the call', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Not authenticated' },
    });

    await expect(deleteOwnAccount()).rejects.toThrow(
      'Failed to delete account: Not authenticated'
    );
  });
});

describe('markOnboarded', () => {
  it('calls the mark_onboarded database function', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: '2026-12-29T12:00:00.000Z', error: null });
    await expect(markOnboarded()).resolves.toBe('2026-12-29T12:00:00.000Z');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('mark_onboarded');
  });
});
