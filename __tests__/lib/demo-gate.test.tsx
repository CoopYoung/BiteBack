import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { fetchRecentPosts, fetchRecentReceipts } from '@/lib/api';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { DEMO_USER_ID, demoFetchLineItems, resetDemoState } from '@/lib/demo';
import { addLineItems, createDraftReceipt } from '@/lib/services/receipt';
import { supabase } from '@/lib/supabase';

/**
 * The demo flag is read when each function runs, so Jest can turn it on for
 * this file and leave it off everywhere else.
 */
describe('demo gate', () => {
  const original = process.env.EXPO_PUBLIC_DEMO;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_DEMO = '1';
    resetDemoState();
  });

  afterAll(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEMO;
    else process.env.EXPO_PUBLIC_DEMO = original;
  });

  it('serves sample receipts without a Supabase query', async () => {
    const receipts = await fetchRecentReceipts(DEMO_USER_ID, 5);
    const posts = await fetchRecentPosts(5);

    expect(receipts[0].restaurant_name).toContain('(sample)');
    expect(posts[0].caption).toContain('Sample');
    expect(posts[0].calories_per_dollar).toBe(180);
  });

  it('creates a draft receipt in memory', async () => {
    const receiptId = await createDraftReceipt(DEMO_USER_ID, 'file://sample.jpg');
    expect(receiptId.startsWith('demo-draft-')).toBe(true);

    const items = await addLineItems(receiptId, [
      { item_name: 'Big Mac', price: 5.99, quantity: 1 },
    ]);
    expect(items[0].calories).toBe(550);
    expect(demoFetchLineItems(receiptId)).toHaveLength(1);
  });

  it('signs into the sample account without calling Supabase auth', async () => {
    const signInSpy = jest.spyOn(supabase.auth, 'signInWithPassword');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.signIn('ada@example.com', 'password');
    });

    expect(result.current.user?.display_name).toBe('ada (sample)');
    expect(signInSpy).not.toHaveBeenCalled();
    signInSpy.mockRestore();
  });
});
