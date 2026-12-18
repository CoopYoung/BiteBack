import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { deleteOwnReceipt } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
  delete process.env.EXPO_PUBLIC_DEMO;
});

describe('deleteOwnReceipt', () => {
  it('discards a draft by deleting its stored photo and then the row', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.storage.from.mockReturnValue({ remove });
    const deleteEq = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({
            data: { image_url: 'user-1/draft-1/original.jpg' },
            error: null,
          }),
        }),
      }),
      delete: jest.fn().mockReturnValue({ eq: deleteEq }),
    });

    await deleteOwnReceipt('draft-1');

    expect(mockSupabase.storage.from).toHaveBeenCalledWith('receipt-images');
    expect(remove).toHaveBeenCalledWith(['user-1/draft-1/original.jpg']);
    expect(deleteEq).toHaveBeenCalledWith('id', 'draft-1');
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(deleteEq.mock.invocationCallOrder[0]);
  });

  it('still deletes the row when the draft has no photo', async () => {
    const remove = jest.fn();
    mockSupabase.storage.from.mockReturnValue({ remove });
    const deleteEq = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({
            data: { image_url: null },
            error: null,
          }),
        }),
      }),
      delete: jest.fn().mockReturnValue({ eq: deleteEq }),
    });

    await deleteOwnReceipt('draft-2');

    expect(remove).not.toHaveBeenCalled();
    expect(deleteEq).toHaveBeenCalledWith('id', 'draft-2');
  });

  it('reports a failed discard', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({
            data: { image_url: null },
            error: null,
          }),
        }),
      }),
      delete: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: { message: 'not allowed' } }),
      }),
    });

    await expect(deleteOwnReceipt('draft-3')).rejects.toThrow('Failed to delete receipt');
  });
});
