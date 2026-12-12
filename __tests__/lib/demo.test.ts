import {
  resetDemoState,
  demoRecentReceipts,
  demoLeaderboard,
  demoSaveReceipt,
  demoCreatePost,
  demoDeleteAccount,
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
      currentTotalScans: 2,
      currentBestScore: 180,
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

  it('returns a typical price for a known sample item', () => {
    const median = demoFetchItemMedian('Big Mac', 'Sample Burger (sample)', 'Austin');
    expect(median?.average_price).toBe(5.49);
    expect(demoFetchItemMedian('dragon fruit souffle')).toBeNull();
  });
});
