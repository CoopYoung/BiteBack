import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { deleteOwnAccount } from '@/lib/api';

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
