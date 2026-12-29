import { isUnfinishedDraft } from '@/lib/drafts';
import {
  resetDemoState,
  demoScanStreak,
  demoRestaurantFavorites,
  demoSetRestaurantFavorite,
  demoRecentReceipts,
  demoReceiptHistory,
  demoWeekInReview,
  demoRestaurantSpots,
  demoLeaderboard,
  demoScopedDinerLeaderboard,
  demoScopedRestaurantLeaderboard,
  demoSetBlock,
  DEMO_USER_ID,
  demoSaveReceipt,
  demoCreatePost,
  demoCreatePostComment,
  demoDinerProfile,
  demoFollowCounts,
  demoNotifications,
  demoUnreadNotificationCount,
  demoSetFollow,
  demoFollowing,
  demoDeleteOwnPost,
  demoDeletePostComment,
  demoMyPostLikes,
  demoPostComments,
  demoRecentPosts,
  demoSetPostLike,
  demoScannedRestaurantNames,
  demoMarkNotificationsRead,
  demoDeleteAccount,
  demoDeleteReceipt,
  demoCreateDraftReceipt,
  demoUpdateDraftReceipt,
  demoFetchReceipt,
  demoFetchLineItems,
  demoFindPossibleDuplicateReceipts,
  demoSetReceiptImageHash,
  demoReplaceLineItems,
  demoSaveMealRating,
  demoFetchReceiptRatings,
  demoFetchRestaurantRatingSummary,
  demoFetchRestaurantBitterScore,
  demoFetchCityBitterScores,
  demoFetchDiscoverLists,
  demoSearchCityDishes,
  demoFetchDishDetail,
  demoSearchCityRestaurants,
  demoFetchScanQuota,
  demoScanReceipt,
  demoFetchFriendsGoPicks,
  demoFetchRestaurantVerdictTally,
  demoSaveRestaurantVerdict,
  demoFetchOwnRestaurantVerdict,
  demoHideTarget,
  demoCurrentUser,
  demoSignIn,
  demoUpdateProfile,
  demoFetchItemMedian,
  demoExport,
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

  it('removes a sample post the diner wrote', () => {
    const post = demoCreatePost(DEMO_USER_ID, { caption: 'Mine' });
    demoDeleteOwnPost(DEMO_USER_ID, post.id);
    expect(demoRecentPosts(20).some((row) => row.id === post.id)).toBe(false);
    expect(() => demoDeleteOwnPost(DEMO_USER_ID, post.id)).toThrow(/not found/);
  });

  it('shows a sample diner without private profile fields', () => {
    const sam = demoDinerProfile('demo-sam');
    expect(sam.display_name).toBe('Sam (sample)');
    expect(sam.city).toBe('Austin');
    expect(sam).not.toHaveProperty('dietary_preferences');
    expect(demoFollowCounts('demo-sam')).toEqual({ followers: 0, following: 0 });
  });

  it('follows another sample diner and filters their posts', () => {
    expect(() => demoSetFollow(DEMO_USER_ID, DEMO_USER_ID, true)).toThrow(/yourself/);
    const unreadBeforeFollow = demoUnreadNotificationCount(DEMO_USER_ID);
    demoSetFollow('demo-sam', DEMO_USER_ID, true);
    expect(demoUnreadNotificationCount(DEMO_USER_ID)).toBe(unreadBeforeFollow + 1);
    expect(demoNotifications(DEMO_USER_ID, 20).some((note) => note.kind === 'follow' && note.actor_id === 'demo-sam' && note.read_at == null)).toBe(true);
    demoSetFollow('demo-sam', DEMO_USER_ID, false);
    expect(demoUnreadNotificationCount(DEMO_USER_ID)).toBe(unreadBeforeFollow);

    demoSetFollow(DEMO_USER_ID, 'demo-sam', true);
    const samPost = demoCreatePost('demo-sam', { caption: 'Sam score' });
    expect(demoFollowing(DEMO_USER_ID)).toEqual(expect.arrayContaining(['demo-sam', 'demo-lee']));
    expect(demoRecentPosts(5, demoFollowing(DEMO_USER_ID)).map((post) => post.id)).toEqual(
      expect.arrayContaining([samPost.id, 'demo-p2']),
    );
    expect(demoExport(DEMO_USER_ID).user_follows.map((row) => row.following_id)).toEqual(
      expect.arrayContaining(['demo-sam', 'demo-lee']),
    );
    demoSetFollow(DEMO_USER_ID, 'demo-sam', false);
    expect(demoFollowing(DEMO_USER_ID)).toEqual(['demo-lee']);
  });

  it('names the author on a sample post and stores a comment', () => {
    expect(demoRecentPosts(5)[0]?.author_name).toBe('Ada (sample)');
    const postId = demoRecentPosts(1)[0]?.id as string;
    const saved = demoCreatePostComment(DEMO_USER_ID, postId, '  Worth it  ');
    expect(saved.display_name).toBe('Ada (sample)');
    expect(saved.body).toBe('Worth it');
    expect(demoPostComments(postId)).toHaveLength(1);
    expect(demoRecentPosts(1)[0]?.comments_count).toBe(1);
    demoDeletePostComment(DEMO_USER_ID, saved.id);
    expect(demoPostComments(postId)).toEqual([]);
    expect(demoRecentPosts(1)[0]?.comments_count).toBe(0);
    expect(demoExport(DEMO_USER_ID).post_comments).toEqual([]);
  });

  it('labels seeded receipts and posts as sample data', () => {
    const receipts = demoRecentReceipts(DEMO_USER_ID, 5);
    expect(receipts[0].restaurant_name).toContain('(sample)');
    expect(demoReceiptHistory(DEMO_USER_ID, { query: 'salad%' }).map((receipt) => receipt.id)).toEqual([
      'demo-r2',
    ]);
    expect(demoReceiptHistory(DEMO_USER_ID, { sort: 'spend' }).map((receipt) => receipt.id)).toEqual([
      'demo-r2',
      'demo-r1',
    ]);
    expect(demoReceiptHistory(DEMO_USER_ID, { sort: 'score' })[0]?.id).toBe('demo-r1');
    const firstHistory = demoReceiptHistory(DEMO_USER_ID, { limit: 1, sort: 'newest' });
    expect(firstHistory).toHaveLength(1);
    const nextHistory = demoReceiptHistory(DEMO_USER_ID, {
      limit: 1,
      sort: 'newest',
      cursor: {
        id: firstHistory[0]!.id,
        createdAt: firstHistory[0]!.created_at,
        sortValue: 0,
      },
    });
    expect(nextHistory[0]?.id).not.toBe(firstHistory[0]?.id);
    expect(demoScanStreak(DEMO_USER_ID, new Date())).toBe(2);
    demoSetRestaurantFavorite(DEMO_USER_ID, 'Taco  Bell', true);
    demoSetRestaurantFavorite(DEMO_USER_ID, 'taco bell', true);
    expect(demoRestaurantFavorites(DEMO_USER_ID).map((favorite) => favorite.restaurant_key)).toEqual([
      'taco bell',
      'sample burger (sample)',
    ]);
    demoSetRestaurantFavorite(DEMO_USER_ID, 'Taco Bell', false);
    expect(demoRestaurantFavorites(DEMO_USER_ID).map((favorite) => favorite.restaurant_key)).toEqual([
      'sample burger (sample)',
    ]);
    const week = demoWeekInReview(DEMO_USER_ID, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString());
    expect(week.spent).toBe(21);
    expect(week.bestMeal?.restaurantName).toContain('Burger');
    const spots = demoRestaurantSpots();
    expect(spots.find((spot) => spot.restaurant_name.includes('Burger'))?.best_score).toBe(180);
    expect(receipts[0].value_score).toBe(180);
    const board = demoLeaderboard('Austin');
    expect(board.every((entry) => entry.user.display_name.includes('(sample)'))).toBe(true);
    expect(board.find((entry) => entry.user.city === 'Chicago')).toBeUndefined();
    expect(board[0].user).not.toHaveProperty('is_premium');
    expect(board[0].user).not.toHaveProperty('bio');
  });

  it('ranks the sample week and pages without private profile fields', () => {
    demoCreateDraftReceipt(DEMO_USER_ID);
    const week = demoLeaderboard(undefined, { period: 'weekly', limit: 10, offset: 0 });
    expect(week).toHaveLength(1);
    expect(week[0].user).toEqual({
      id: DEMO_USER_ID,
      display_name: 'Ada (sample)',
      city: 'Austin',
      country: 'US',
    });
    expect(week[0].best_score).toBe(180);
    expect(week[0].total_scans).toBe(2);
    expect(week[0].rank).toBe(1);

    const page = demoLeaderboard('Austin', { period: 'alltime', limit: 1, offset: 1 });
    expect(page).toEqual([
      {
        rank: 2,
        user: { id: 'demo-sam', display_name: 'Sam (sample)', city: 'Austin', country: 'US' },
        best_score: 120,
        total_scans: 4,
      },
    ]);
    expect(demoLeaderboard('Chicago', { period: 'weekly' })).toEqual([]);
    expect(demoLeaderboard(undefined, { period: 'weekly', limit: 0, offset: -1 })).toHaveLength(1);
  });

  it('scopes sample diners and restaurants and keeps the viewer rank', () => {
    const city = demoScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      limit: 50,
      offset: 0,
    });
    expect(city.entries.every((entry) => entry.user.city === 'Austin')).toBe(true);
    expect(city.viewerRank).toBe(1);

    const country = demoScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'country',
      limit: 2,
      offset: 0,
    });
    expect(country.entries).toHaveLength(2);
    expect(country.viewerRank).toBe(1);

    demoSetBlock(DEMO_USER_ID, 'demo-sam', true);
    const blocked = demoScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      limit: 50,
      offset: 0,
    });
    expect(blocked.entries.some((entry) => entry.user.id === 'demo-sam')).toBe(false);

    const restaurants = demoScopedRestaurantLeaderboard({
      period: 'alltime',
      scope: 'city',
      limit: 20,
      offset: 0,
    });
    expect(restaurants.length).toBeGreaterThan(0);
    expect(restaurants.every((row) => row.sampleCount >= 5)).toBe(true);
    expect(restaurants.every((row) => row.confidence === 'med' || row.confidence === 'high')).toBe(true);
    const page = demoScopedRestaurantLeaderboard({
      period: 'alltime',
      scope: 'global',
      limit: 1,
      offset: 1,
    });
    expect(page[0]?.rank).toBe(2);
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
    expect(post.calories_per_dollar).toBe(200);
    const unreadBefore = demoUnreadNotificationCount(DEMO_USER_ID);
    demoSetPostLike(DEMO_USER_ID, post.id, true);
    demoSetPostLike(DEMO_USER_ID, post.id, true);
    expect(demoUnreadNotificationCount(DEMO_USER_ID)).toBe(unreadBefore);
    expect(demoMyPostLikes(DEMO_USER_ID)).toEqual([post.id]);
    expect(demoRecentPosts(5).find((row) => row.id === post.id)?.likes_count).toBe(1);
    demoSetPostLike(DEMO_USER_ID, post.id, false);
    expect(demoMyPostLikes(DEMO_USER_ID)).toEqual([]);

    const exported = demoExport(DEMO_USER_ID);
    expect(exported.receipts.length).toBeGreaterThan(0);
    expect(exported.posts.some((row) => row.id === post.id)).toBe(true);
    expect(exported.reviews.length).toBeGreaterThan(0);
    expect(exported.notification_preferences.user_id).toBe(DEMO_USER_ID);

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

  it('keeps review corrections on a sample draft until it is saved', () => {
    const id = demoCreateDraftReceipt(DEMO_USER_ID);
    demoUpdateDraftReceipt(id, DEMO_USER_ID, {
      restaurantName: 'Corrected Grill',
      locationCity: 'Dallas',
      subtotal: 7,
      tax: 1,
    });
    const draft = demoFetchReceipt(id);
    expect(draft.restaurant_name).toBe('Corrected Grill');
    expect(draft.location_city).toBe('Dallas');
    expect(draft.total).toBe(0);
    expect(isUnfinishedDraft(draft)).toBe(true);
  });

  it('saves a sample receipt_date without rewriting created_at', () => {
    const id = demoCreateDraftReceipt(DEMO_USER_ID);
    const createdAt = demoFetchReceipt(id).created_at;
    const saved = demoSaveReceipt(id, DEMO_USER_ID, {
      restaurantName: 'Dated Grill',
      subtotal: 8,
      total: 8,
      totalCalories: 800,
      receiptDate: '2026-12-20',
    });
    expect(saved.receipt_date).toBe('2026-12-20');
    expect(saved.created_at).toBe(createdAt);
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

  it('keeps demo ratings when a saved receipt is edited', () => {
    const id = demoCreateDraftReceipt(DEMO_USER_ID);
    const save = (restaurantName: string) =>
      demoSaveReceipt(id, DEMO_USER_ID, {
        restaurantName,
        subtotal: 4,
        total: 4,
        totalCalories: 400,
        locationCity: 'Austin',
      });
    save('Edited Grill');
    const row = { receipt_id: id, item_name: 'Fries', price: 2, quantity: 1, calories: 300 };
    const items = demoReplaceLineItems(id, [row, { ...row, item_name: 'Soup' }]);
    const values = {
      userId: DEMO_USER_ID,
      receiptId: id,
      taste: 4,
      quality: null,
      portion: null,
      would_order_again: true,
      note: 'Crispy',
    };
    const fries = demoSaveMealRating({ ...values, lineItemId: items[0].id });
    demoSaveMealRating({ ...values, lineItemId: items[1].id });

    save('Renamed Grill');
    const replaced = demoReplaceLineItems(id, [{ ...row, id: items[0].id, item_name: 'Wedges' }]);
    expect(replaced[0]?.id).toBe(items[0].id);
    expect(demoFetchLineItems(id).map((item) => item.id)).toEqual([items[0].id]);
    expect(demoFetchReceiptRatings(id, DEMO_USER_ID)).toEqual([
      expect.objectContaining({
        id: fries.id,
        item_key: 'wedges',
        restaurant_key: 'renamed grill',
        note: 'Crispy',
      }),
    ]);
    expect(demoFetchRestaurantRatingSummary('Edited Grill', 'Austin').count).toBe(0);
    expect(demoFetchRestaurantRatingSummary('Renamed Grill', 'Austin').count).toBe(1);
  });

  it('stores dietary preferences on the sample profile', () => {
    const saved = demoUpdateProfile(DEMO_USER_ID, {
      dietary_preferences: {
        vegan: false,
        vegetarian: true,
        keto: false,
        allergies: ['peanuts'],
      },
    });
    expect(saved.dietary_preferences?.vegetarian).toBe(true);
    expect(demoCurrentUser().dietary_preferences?.allergies).toEqual(['peanuts']);
  });

  it('lists distinct scored sample restaurants and marks only shown alerts read', () => {
    demoCreateDraftReceipt(DEMO_USER_ID);
    const scanned = demoScannedRestaurantNames(DEMO_USER_ID);
    expect(scanned.every((name) => name.length > 0)).toBe(true);
    expect(new Set(scanned).size).toBe(scanned.length);
    expect(scanned).not.toContain('New Receipt');

    demoSetFollow('demo-sam', DEMO_USER_ID, true);
    demoSetFollow('demo-riley', DEMO_USER_ID, true);
    const first = demoNotifications(DEMO_USER_ID, 1)[0];
    expect(first?.read_at).toBeNull();
    demoMarkNotificationsRead(DEMO_USER_ID, first ? [first.id] : []);
    expect(demoNotifications(DEMO_USER_ID, 3).filter((note) => note.read_at == null)).toHaveLength(2);
  });

  it('returns a typical price for a known sample item', () => {
    const median = demoFetchItemMedian('Big Mac', 'Sample Burger (sample)', 'Austin');
    expect(median?.average_price).toBe(5.49);
    expect(demoFetchItemMedian('dragon fruit souffle')).toBeNull();
  });

  it('warns when a sample receipt matches details or the same photo', () => {
    const first = demoCreateDraftReceipt(DEMO_USER_ID, 'file://one.jpg');
    demoSetReceiptImageHash(first, 'aaa111');
    demoSaveReceipt(first, DEMO_USER_ID, {
      restaurantName: 'Demo Dup',
      subtotal: 8,
      total: 9,
      totalCalories: 900,
      locationCity: 'Austin',
      imageHash: 'aaa111',
    });

    const details = demoFindPossibleDuplicateReceipts({
      restaurantName: 'demo  dup',
      city: 'austin',
      total: 9,
      createdAt: new Date().toISOString(),
    });
    expect(details.map((row) => row.id)).toEqual([first]);
    expect(details[0]?.matched_rule).toBe('details');

    const photo = demoFindPossibleDuplicateReceipts({
      restaurantName: 'Other Place',
      city: 'Dallas',
      total: 3,
      createdAt: new Date().toISOString(),
      imageHash: 'AAA111',
    });
    expect(photo[0]?.matched_rule).toBe('photo');

    const draft = demoCreateDraftReceipt(DEMO_USER_ID);
    expect(
      demoFindPossibleDuplicateReceipts({
        restaurantName: 'Demo Dup',
        city: 'Austin',
        total: 9,
        createdAt: new Date().toISOString(),
        excludeReceiptId: first,
      }),
    ).toEqual([]);
    expect(draft).toBeTruthy();
  });

  it('computes demo Bitter Scale scores for sample restaurants', () => {
    const burger = demoFetchRestaurantBitterScore('Sample Burger (sample)', 'Austin');
    expect(burger).toBeTruthy();
    expect(burger?.score).toBeGreaterThan(0);
    expect(burger?.bandLabel).toBeTruthy();
    expect(demoFetchCityBitterScores('Austin').length).toBeGreaterThan(0);
  });

  it('classifies demo Discover lists for Austin', () => {
    const lists = demoFetchDiscoverLists('Austin');
    expect(lists.go_now.some((row) => row.restaurantName.includes('Crowd Kitchen'))).toBe(true);
    const goKeys = new Set(lists.go_now.map((row) => row.restaurantKey));
    expect(lists.hidden_gems.some((row) => goKeys.has(row.restaurantKey))).toBe(false);
    expect(demoFetchReceipt('demo-r1').total).toBe(8);
    expect(demoFetchLineItems('demo-r1')[0]?.price).toBe(7.2);
    expect(demoNotifications(DEMO_USER_ID, 10).length).toBeGreaterThan(0);
    expect(lists.hidden_gems.some((row) => row.restaurantName.includes('Quiet Gem'))).toBe(true);
    expect(lists.slipping.some((row) => row.restaurantName.includes('Fading Tacos'))).toBe(true);
    expect(lists.avoid.some((row) => row.restaurantName.includes('Grease Trap'))).toBe(true);
    expect(demoSearchCityRestaurants('Austin', 'Quiet').some((row) => row.restaurantName.includes('Quiet Gem'))).toBe(
      true,
    );
    const dishes = demoSearchCityDishes('Austin', 'burrito');
    expect(dishes.some((row) => row.itemName.includes('Chicken burrito'))).toBe(true);
    expect(dishes.every((row) => row.city === 'Austin')).toBe(true);
    expect(dishes[0]?.sampleCount).toBeGreaterThanOrEqual(5);
    const dish = demoFetchDishDetail('austin', 'crowd kitchen (sample)', 'chicken burrito (sample)');
    expect(dish?.itemName.toLowerCase()).toContain('chicken burrito');
    expect(dish?.sampleCount).toBeGreaterThanOrEqual(2);
    expect(dish?.similarDishes.length).toBeGreaterThan(0);
    expect(dish?.priceHistory.length).toBeGreaterThan(0);
    const spark = lists.go_now.find((row) => row.restaurantName.includes('Crowd Kitchen'))?.sparkline ?? [];
    const unique = new Set(spark.filter((value) => value != null));
    expect(unique.size).toBeGreaterThan(1);
  });

  it('blocks a demo scan when the daily quota is used up', () => {
    const store = new Map<string, string>([['biteback-demo-scans-used', '10']]);
    const sessionStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: sessionStorage });
    try {
      expect(demoFetchScanQuota().scansRemaining).toBe(0);
      const blocked = demoScanReceipt('file:///receipt.jpg');
      expect(blocked.scanError).toBe('limit');
      expect(blocked.items).toEqual([]);
      expect(demoFetchScanQuota().scansRemaining).toBe(0);
    } finally {
      delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    }
  });

  it('alerts the demo follower once per verdict across Avoid and Go toggles', () => {
    const saved = demoSaveRestaurantVerdict({
      userId: 'demo-lee',
      verdict: 'go',
      restaurantName: 'Toggle Demo Cafe',
      city: 'Austin',
    });
    const goNotes = () =>
      demoNotifications(DEMO_USER_ID, 50).filter(
        (note) => note.kind === 'go_verdict' && note.post_id === saved.id,
      );
    expect(goNotes()).toHaveLength(1);
    for (let i = 0; i < 3; i += 1) {
      demoSaveRestaurantVerdict({
        userId: 'demo-lee',
        verdict: 'avoid',
        restaurantName: 'Toggle Demo Cafe',
        city: 'Austin',
      });
      expect(goNotes()).toHaveLength(0);
      demoSaveRestaurantVerdict({
        userId: 'demo-lee',
        verdict: 'go',
        restaurantName: 'Toggle Demo Cafe',
        city: 'Austin',
      });
      expect(goNotes()).toHaveLength(0);
    }
  });

  it('keeps a hidden demo verdict and blocks a replacement post', () => {
    const saved = demoSaveRestaurantVerdict({
      userId: DEMO_USER_ID,
      verdict: 'avoid',
      restaurantName: 'Hidden Demo Cafe',
      city: 'Austin',
    });
    demoSignIn('moderator@sample.test');
    demoHideTarget('post', saved.id);
    demoSignIn('ada@sample.test');
    expect(() => demoDeleteOwnPost(DEMO_USER_ID, saved.id)).toThrow(/Hidden verdicts cannot be deleted/);
    const edited = demoSaveRestaurantVerdict({
      userId: DEMO_USER_ID,
      verdict: 'go',
      restaurantName: 'Hidden Demo Cafe',
      city: 'Austin',
    });
    expect(edited.id).toBe(saved.id);
  });

  it('tallies demo verdicts, lists friends picks, and edits one verdict', () => {
    expect(demoFetchRestaurantVerdictTally('Crowd Kitchen (sample)', 'Austin')).toEqual({
      goCount: 1,
      avoidCount: 1,
      totalCount: 2,
      goPct: 50,
    });
    expect(demoFetchFriendsGoPicks('Austin').map((row) => row.restaurantKey)).toEqual([
      'crowd kitchen (sample)',
    ]);
    const saved = demoSaveRestaurantVerdict({
      userId: DEMO_USER_ID,
      verdict: 'go',
      note: 'Back again',
      restaurantName: 'Crowd Kitchen (sample)',
      city: 'Austin',
    });
    expect(saved.verdict).toBe('go');
    expect(demoFetchOwnRestaurantVerdict(DEMO_USER_ID, 'Crowd Kitchen (sample)', 'Austin')?.caption).toBe(
      'Back again',
    );
    expect(demoFetchRestaurantVerdictTally('Crowd Kitchen (sample)', 'Austin').goCount).toBe(2);
    const edited = demoSaveRestaurantVerdict({
      userId: DEMO_USER_ID,
      verdict: 'avoid',
      restaurantName: 'Crowd Kitchen (sample)',
      city: 'Austin',
    });
    expect(edited.id).toBe(saved.id);
    expect(edited.verdict).toBe('avoid');
  });

  it('rate-limits a fourth sample export in a day', () => {
    demoExport(DEMO_USER_ID);
    demoExport(DEMO_USER_ID);
    demoExport(DEMO_USER_ID);
    expect(() => demoExport(DEMO_USER_ID)).toThrow(/Too many exports/);
  });
});
