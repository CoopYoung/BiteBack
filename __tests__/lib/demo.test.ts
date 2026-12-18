import { isUnfinishedDraft } from '@/lib/drafts';
import {
  resetDemoState,
  demoRecentReceipts,
  demoLeaderboard,
  demoSaveReceipt,
  demoCreatePost,
  demoDeleteAccount,
  demoDeleteReceipt,
  demoCreateDraftReceipt,
  demoReplaceLineItems,
  demoFetchLineItems,
  demoCurrentUser,
  demoFetchItemMedian,
  demoExport,
  DEMO_USER_ID,
  isDemoMode,
} from '@/lib/demo';

describe('demo sample session', () => {
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_DEMO;
    resetDemoState();
  });

  it('stays off unless EXPO_PUBLIC_DEMO is exactly 1', () => {
    expect(isDemoMode()).toBe(false);
    process.env.EXPO_PUBLIC_DEMO = '1';
    expect(isDemoMode()).toBe(true);
    delete process.env.EXPO_PUBLIC_DEMO;
  });

  it('labels seeded receipts and posts as sample data', () => {
    const receipts = demoRecentReceipts(DEMO_USER_ID, 5);
    expect(receipts[0].restaurant_name).toContain('(sample)');
    expect(receipts[0].value_score).toBe(180);
    const board = demoLeaderboard('Austin');
    expect(board.every((entry) => entry.user.display_name.includes('(sample)'))).toBe(true);
    expect(board.find((entry) => entry.user.city === 'Chicago')).toBeUndefined();
  });

  it('saves a score, posts it, then delete clears the sample account', () => {
    const saved = demoSaveReceipt('demo-r1', DEMO_USER_ID, {
      restaurantName: 'Sample Burger (sample)',
      subtotal: 10,
      total: 10,
      totalCalories: 2000,
      locationCity: 'Austin',
    });
    expect(saved.calories_per_dollar).toBe(200);

    const post = demoCreatePost(DEMO_USER_ID, {
      receiptId: saved.id,
      caption: 'Sample score: 200 cal/$',
    });
    expect(post.caption).toContain('Sample');

    const exported = demoExport(DEMO_USER_ID);
    expect(exported.receipts.length).toBeGreaterThan(0);
    expect(exported.posts.some((row) => row.id === post.id)).toBe(true);

    demoDeleteAccount();
    expect(demoRecentReceipts(DEMO_USER_ID, 5)).toEqual([]);
    expect(demoExport(DEMO_USER_ID).posts).toEqual([]);
  });

  it('lists an unfinished sample draft and discard removes it without changing scans', () => {
    const before = demoCurrentUser().total_scans;
    const id = demoCreateDraftReceipt(DEMO_USER_ID, 'demo-user/demo-draft/original.jpg');
    const drafts = demoRecentReceipts(DEMO_USER_ID, 5).filter((receipt) => receipt.id === id);
    expect(drafts).toHaveLength(1);
    expect(isUnfinishedDraft(drafts[0])).toBe(true);
    expect(demoCurrentUser().total_scans).toBe(before);

    demoDeleteReceipt(id);

    expect(demoRecentReceipts(DEMO_USER_ID, 5).some((receipt) => receipt.id === id)).toBe(false);
    expect(demoCurrentUser().total_scans).toBe(before);
  });

  it('replaces line items on a saved sample receipt and refuses a draft', () => {
    const id = demoCreateDraftReceipt(DEMO_USER_ID);
    expect(() =>
      demoReplaceLineItems(id, [
        { receipt_id: id, item_name: 'Fries', price: 2, quantity: 1, calories: 300 },
      ])
    ).toThrow(/not allowed/);

    demoSaveReceipt(id, DEMO_USER_ID, {
      restaurantName: 'Edited Grill',
      subtotal: 4,
      total: 4,
      totalCalories: 400,
    });

    const replaced = demoReplaceLineItems(id, [
      { receipt_id: id, item_name: 'Fries', price: 2, quantity: 1, calories: 300 },
    ]);
    expect(replaced).toHaveLength(1);
    expect(demoFetchLineItems(id).map((item) => item.item_name)).toEqual(['Fries']);

    expect(demoReplaceLineItems(id, [])).toEqual([]);
    expect(demoFetchLineItems(id)).toEqual([]);
  });

  it('returns a typical price for a known sample item', () => {
    const median = demoFetchItemMedian('Big Mac', 'Sample Burger (sample)', 'Austin');
    expect(median?.average_price).toBe(5.49);
    expect(demoFetchItemMedian('dragon fruit souffle')).toBeNull();
  });
});
