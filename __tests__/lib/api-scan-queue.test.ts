import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { saveReceipt } from '@/lib/api';

describe('saveReceipt idempotency', () => {
  beforeEach(() => {
    resetSupabaseMocks();
  });

  it('returns the existing receipt when a retried insert hits the client_request_id constraint', async () => {
    const existing = {
      id: 'saved-1',
      user_id: 'user-123',
      restaurant_name: 'Queue Grill',
      client_request_id: '11111111-1111-4111-8111-111111111111',
    };

    mockSupabase.from.mockImplementation(() => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
      }),
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: existing, error: null }),
          }),
        }),
      }),
      insert: () => ({
        select: () => ({
          single: () =>
            Promise.resolve({
              data: null,
              error: { code: '23505', message: 'duplicate key value violates unique constraint' },
            }),
        }),
      }),
    }));

    const result = await saveReceipt('draft-1', 'user-123', {
      restaurantName: 'Queue Grill',
      subtotal: 7,
      total: 8,
      totalCalories: 1600,
      clientRequestId: '11111111-1111-4111-8111-111111111111',
    });

    expect(result.id).toBe('saved-1');
    expect(result.client_request_id).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('inserts a scored receipt when the offline draft never reached the server', async () => {
    const inserted = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      user_id: 'user-123',
      restaurant_name: 'Queue Grill',
      receipt_date: '2026-12-28',
      client_request_id: '11111111-1111-4111-8111-111111111111',
    };

    mockSupabase.from.mockImplementation(() => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
      }),
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      }),
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: () => Promise.resolve({ data: { ...inserted, ...payload }, error: null }),
        }),
      }),
    }));

    const result = await saveReceipt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'user-123', {
      restaurantName: 'Queue Grill',
      subtotal: 7,
      tax: 1,
      total: 8,
      totalCalories: 1600,
      receiptDate: '2026-12-28',
      clientRequestId: '11111111-1111-4111-8111-111111111111',
    });

    expect(result.receipt_date).toBe('2026-12-28');
    expect(result.client_request_id).toBe('11111111-1111-4111-8111-111111111111');
  });
});
