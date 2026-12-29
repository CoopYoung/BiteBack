import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchRecentReceipts,
  fetchScannedRestaurantNames,
  fetchOwnProfile,
  fetchLeaderboard,
  fetchScopedDinerLeaderboard,
  fetchScopedRestaurantLeaderboard,
  fetchUserBadges,
  saveReceipt,
  updateDraftReceipt,
  updateUserProfile,
  fetchReceipt,
  fetchLineItems,
  fetchItemMedian,
  createPost,
  createPostComment,
  deleteOwnPost,
  deleteOwnPostComment,
  fetchDinerProfile,
  fetchFollowCounts,
  fetchNotifications,
  fetchUnreadNotificationCount,
  fetchFollowing,
  fetchMyPostLikes,
  fetchPostComments,
  fetchRecentPosts,
  markNotificationsRead,
  setFollow,
  setPostLike,
  exportUserData,
  deleteOwnAccount,
} from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

beforeEach(() => {
  resetSupabaseMocks();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('fetchOwnProfile', () => {
  it('loads the signed-in profile through get_own_profile', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: { id: 'u1', display_name: 'Ada', bio: 'secret', is_premium: false },
      error: null,
    });

    await expect(fetchOwnProfile()).resolves.toMatchObject({ id: 'u1', bio: 'secret' });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_own_profile');
  });
});

describe('fetchScannedRestaurantNames', () => {
  it('asks the database for distinct scored restaurant names', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [{ restaurant_name: 'Taco Stand' }, { restaurant_name: 'Curry House' }],
      error: null,
    });

    await expect(fetchScannedRestaurantNames('u1')).resolves.toEqual(['Taco Stand', 'Curry House']);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_scanned_restaurant_names');
  });
});

describe('fetchRecentReceipts', () => {
  it('returns receipts for a user', async () => {
    const mockReceipts = [
      { id: '1', restaurant_name: 'McDonalds', total: 12.5 },
      { id: '2', restaurant_name: 'Taco Bell', total: 8.0 },
    ];

    const limitMock = jest.fn().mockResolvedValue({
      data: mockReceipts,
      error: null,
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit: limitMock,
          }),
        }),
      }),
    } as any);

    const results = await fetchRecentReceipts('user-123', 5);

    expect(results).toHaveLength(2);
    expect(results[0].restaurant_name).toBe('McDonalds');
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
  });

  it('throws on error', async () => {
    const limitMock = jest.fn().mockResolvedValue({
      data: null,
      error: { message: 'RLS denied' },
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit: limitMock,
          }),
        }),
      }),
    } as any);

    await expect(fetchRecentReceipts('user-123')).rejects.toThrow('Failed to fetch receipts');
  });
});

describe('fetchLeaderboard', () => {
  it('maps public columns and keeps the rank from the query', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          rank: 51,
          user_id: 'u51',
          display_name: 'Page Two',
          city: 'Austin',
          best_score: '80.00',
          total_scans: 3,
          bio: 'secret',
          is_premium: true,
          dietary_preferences: { vegan: true },
        },
      ],
      error: null,
    });

    const results = await fetchLeaderboard('alltime', 50, undefined, 50);

    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_leaderboard', {
      p_period: 'alltime',
      p_city: '',
      p_limit: 50,
      p_offset: 50,
    });
    expect(results).toEqual([
      {
        rank: 51,
        user: { id: 'u51', display_name: 'Page Two', city: 'Austin' },
        best_score: 80,
        total_scans: 3,
      },
    ]);
    expect(results[0].user).not.toHaveProperty('bio');
    expect(results[0].user).not.toHaveProperty('is_premium');
    expect(results[0].user).not.toHaveProperty('dietary_preferences');
  });

  it('asks for the weekly page in a city', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: [], error: null });

    await fetchLeaderboard('weekly', 10, 'Austin', 5);

    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_leaderboard', {
      p_period: 'weekly',
      p_city: 'Austin',
      p_limit: 10,
      p_offset: 5,
    });
  });

  it('throws on error', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'query failed' },
    });

    await expect(fetchLeaderboard()).rejects.toThrow('Failed to fetch leaderboard');
  });
});

describe('scoped leaderboards', () => {
  it('maps diner rows, drops private fields, and keeps the viewer rank', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          rank: 2,
          user_id: 'u2',
          display_name: 'Sam',
          city: 'Austin',
          country: 'US',
          best_score: '90',
          total_scans: 3,
          viewer_rank: 12,
          bio: 'secret',
        },
      ],
      error: null,
    });

    const result = await fetchScopedDinerLeaderboard({
      period: 'weekly',
      scope: 'country',
      country: 'us',
      city: 'Austin',
      limit: 10,
      offset: 0,
    });

    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_scoped_diner_leaderboard', {
      p_period: 'weekly',
      p_scope: 'country',
      p_limit: 10,
      p_offset: 0,
      p_country: 'US',
      p_city: 'Austin',
    });
    expect(result.viewerRank).toBe(12);
    expect(result.entries[0].user).toEqual({
      id: 'u2',
      display_name: 'Sam',
      city: 'Austin',
      country: 'US',
    });
    expect(result.entries[0].user).not.toHaveProperty('bio');
  });

  it('maps restaurant leaderboard rows', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          rank: 1,
          restaurant_key: 'taco stand',
          city_key: 'austin',
          restaurant_name: 'Taco Stand',
          city: 'Austin',
          country: 'US',
          score: '81.2',
          band: 'sweet',
          confidence: 'med',
          sample_count: 6,
        },
      ],
      error: null,
    });

    const rows = await fetchScopedRestaurantLeaderboard({ scope: 'city', city: 'Austin' });
    expect(rows[0]).toMatchObject({
      rank: 1,
      restaurantName: 'Taco Stand',
      score: 81.2,
      sampleCount: 6,
    });
  });
});

describe('fetchUserBadges', () => {
  it('returns badges with earned status', async () => {
    let callCount = 0;
    mockSupabase.from.mockImplementation((table: string) => {
      callCount++;
      if (table === 'user_badges') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ badge_id: 'b1', earned_at: '2024-01-01' }],
              error: null,
            }),
          }),
        } as any;
      }
      // badges table
      return {
        select: jest.fn().mockResolvedValue({
          data: [
            { id: 'b1', name: 'First Bite', category: 'starter' },
            { id: 'b2', name: 'Deal Hunter', category: 'scoring' },
          ],
          error: null,
        }),
      } as any;
    });

    const results = await fetchUserBadges('user-123');

    expect(results).toHaveLength(2);
    expect(results.find((b) => b.id === 'b1')?.earned).toBe(true);
    expect(results.find((b) => b.id === 'b2')?.earned).toBe(false);
  });

  it('throws when user_badges query fails', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'RLS error' },
        }),
      }),
    } as any);

    await expect(fetchUserBadges('user-123')).rejects.toThrow('Failed to fetch badges');
  });
});

describe('saveReceipt', () => {
  function mockReceiptSave(receipt: { id: string; restaurant_name: string }) {
    const userUpdates: Array<Record<string, unknown>> = [];
    const receiptUpdates: Array<Record<string, unknown>> = [];
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          update: (payload: Record<string, unknown>) => {
            userUpdates.push(payload);
            return { eq: () => Promise.resolve({ error: null }) };
          },
        };
      }
      return {
        update: (payload: Record<string, unknown>) => {
          receiptUpdates.push(payload);
          return {
            eq: () => ({
              select: () => ({
                single: () => Promise.resolve({ data: receipt, error: null }),
              }),
            }),
          };
        },
      };
    });
    return { userUpdates, receiptUpdates };
  }

  it('updates the receipt and does not write total_scans for a new receipt', async () => {
    const { userUpdates, receiptUpdates } = mockReceiptSave({
      id: 'r-new',
      restaurant_name: 'McDonalds',
    });

    const result = await saveReceipt('r-new', 'user-123', {
      restaurantName: 'McDonalds',
      subtotal: 9.0,
      total: 10.0,
      totalCalories: 1500,
      locationCity: 'Austin',
    });

    expect(result.restaurant_name).toBe('McDonalds');
    expect(receiptUpdates).toHaveLength(1);
    expect(receiptUpdates[0]?.location_city).toBe('Austin');
    expect(receiptUpdates[0]?.total_scans).toBeUndefined();
    expect(userUpdates).toEqual([]);
  });

  it('leaves total_scans unchanged when the same receipt is saved again', async () => {
    const { userUpdates } = mockReceiptSave({
      id: 'r1',
      restaurant_name: 'Diner',
    });
    mockSupabase.from.mockClear();
    const params = {
      restaurantName: 'Diner',
      subtotal: 8,
      total: 8,
      totalCalories: 800,
    };

    await saveReceipt('r1', 'user-123', params);
    await saveReceipt('r1', 'user-123', params);

    expect(userUpdates).toEqual([]);
    expect(mockSupabase.from).not.toHaveBeenCalledWith('users');
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
  });

  it('throws when the user id is missing', async () => {
    await expect(
      saveReceipt('r1', '', {
        restaurantName: 'Test',
        subtotal: 0,
        total: 10,
        totalCalories: 500,
      })
    ).rejects.toThrow('missing user');
  });

  it('stores diner-entered tax and date on save', async () => {
    const { receiptUpdates } = mockReceiptSave({
      id: 'r-tax',
      restaurant_name: 'Gallery Grill',
    });

    await saveReceipt('r-tax', 'user-123', {
      restaurantName: 'Gallery Grill',
      subtotal: 7,
      tax: 1,
      total: 10,
      totalCalories: 1600,
      locationCity: 'Dallas',
      receiptDate: '2026-12-28',
    });

    expect(receiptUpdates[0]?.tax).toBe(1);
    expect(receiptUpdates[0]?.receipt_date).toBe('2026-12-28');
    expect(receiptUpdates[0]?.created_at).toBeUndefined();
    expect(receiptUpdates[0]?.location_city).toBe('Dallas');
  });

  it('throws when receipt update fails', async () => {
    mockSupabase.from.mockReturnValue({
      update: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            single: jest.fn().mockResolvedValue({
              data: null,
              error: { message: 'not found' },
            }),
          }),
        }),
      }),
    });

    await expect(
      saveReceipt('r1', 'user-123', {
        restaurantName: 'Test',
        subtotal: 0,
        total: 10,
        totalCalories: 500,
      })
    ).rejects.toThrow('Failed to save receipt');
  });
});

describe('updateDraftReceipt', () => {
  it('writes corrections on an unfinished draft and leaves total unset', async () => {
    const builder = createQueryBuilder({ data: null, error: null });
    mockSupabase.from.mockReturnValue(builder);

    await updateDraftReceipt('draft-1', 'user-123', {
      restaurantName: 'Corrected Grill',
      locationCity: 'Dallas',
      subtotal: 7,
      tax: 1,
      receiptDate: '2026-12-28',
    });

    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
    expect(builder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurant_name: 'Corrected Grill',
        location_city: 'Dallas',
        subtotal: 7,
        tax: 1,
        receipt_date: '2026-12-28',
      }),
    );
    expect(builder.update.mock.calls[0][0].total).toBeUndefined();
    expect(builder.update.mock.calls[0][0].created_at).toBeUndefined();
    expect(builder.lte).toHaveBeenCalledWith('total', 0);
  });
});

describe('updateUserProfile', () => {
  it('updates display_name and city', async () => {
    const mockUser = { id: 'u1', display_name: 'New Name', city: 'NYC' };
    const eq = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.from.mockReturnValue({
      update: jest.fn().mockReturnValue({ eq }),
    } as any);
    mockSupabase.rpc.mockResolvedValue({ data: mockUser, error: null });

    const result = await updateUserProfile('u1', { display_name: 'New Name', city: 'NYC' });

    expect(result.display_name).toBe('New Name');
    expect(mockSupabase.from).toHaveBeenCalledWith('users');
    expect(eq).toHaveBeenCalledWith('id', 'u1');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_own_profile');
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      update: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: { message: 'forbidden' } }),
      }),
    } as any);

    await expect(
      updateUserProfile('u1', { display_name: 'Test' })
    ).rejects.toThrow('Failed to update profile');
  });
});

describe('fetchReceipt', () => {
  it('returns a single receipt', async () => {
    const mockReceipt = { id: 'r1', restaurant_name: 'McDonalds', total: 12 };

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({
            data: mockReceipt,
            error: null,
          }),
        }),
      }),
    } as any);

    const result = await fetchReceipt('r1');

    expect(result.restaurant_name).toBe('McDonalds');
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({
            data: null,
            error: { message: 'not found' },
          }),
        }),
      }),
    } as any);

    await expect(fetchReceipt('bad-id')).rejects.toThrow('Failed to fetch receipt');
  });
});

describe('fetchLineItems', () => {
  it('returns items for a receipt', async () => {
    const items = [{ id: 'li1', item_name: 'Big Mac', price: 5.99, quantity: 1, calories: 550 }];
    const orderMock = jest.fn().mockResolvedValue({ data: items, error: null });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: orderMock,
        }),
      }),
    } as any);

    const result = await fetchLineItems('r1');

    expect(result).toEqual(items);
    expect(mockSupabase.from).toHaveBeenCalledWith('line_items');
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockResolvedValue({ data: null, error: { message: 'denied' } }),
        }),
      }),
    } as any);

    await expect(fetchLineItems('r1')).rejects.toThrow('Failed to fetch line items');
  });
});

describe('fetchItemMedian', () => {
  it('returns the first crowdsourced median', async () => {
    const median = {
      id: 'm1',
      item_name: 'fries',
      restaurant_name: 'McDonalds',
      city: 'Austin',
      average_price: 3.5,
      sample_count: 4,
    };
    const limitMock = jest.fn().mockResolvedValue({ data: [median], error: null });
    const eqCity = jest.fn().mockReturnValue({ limit: limitMock });
    const eqRestaurant = jest.fn().mockReturnValue({ eq: eqCity });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({ eq: eqRestaurant }),
      }),
    });

    const result = await fetchItemMedian('Fries', 'McDonalds', 'Austin');

    expect(result?.average_price).toBe(3.5);
    expect(mockSupabase.from).toHaveBeenCalledWith('item_medians');
  });

  it('returns null when no samples exist', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }),
    } as any);

    expect(await fetchItemMedian('fries')).toBeNull();
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue({ data: null, error: { message: 'denied' } }),
        }),
      }),
    } as any);

    await expect(fetchItemMedian('fries')).rejects.toThrow('Failed to fetch item median');
  });
});

describe('createPost', () => {
  it('inserts a caption for the user', async () => {
    const post = { id: 'p1', caption: '150 cal/$', user_id: 'u1' };
    const insert = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        single: jest.fn().mockResolvedValue({ data: post, error: null }),
      }),
    });
    mockSupabase.from.mockReturnValue({ insert } as any);

    const result = await createPost('u1', { receiptId: 'r1', caption: '150 cal/$' });

    expect(result.id).toBe('p1');
    expect(insert).toHaveBeenCalledWith({
      user_id: 'u1',
      receipt_id: 'r1',
      caption: '150 cal/$',
      image_url: null,
    });
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({ data: null, error: { message: 'denied' } }),
        }),
      }),
    } as any);

    await expect(createPost('u1', { caption: 'hi' })).rejects.toThrow('Failed to create post');
  });
});

describe('fetchRecentPosts', () => {
  it('returns recent posts and caches them', async () => {
    const posts = [{ id: 'p1', caption: 'Shared' }];
    const builder = createQueryBuilder();
    builder._setResponse({ data: posts, error: null });
    mockSupabase.from.mockReturnValue(builder);

    const result = await fetchRecentPosts(5);

    expect(result).toEqual(posts);
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(builder.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('cache:posts:5:start', JSON.stringify(posts));
  });

  it('falls back to cache on error', async () => {
    const cached = [{ id: 'p1', caption: 'Cached' }];
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cached));
    const builder = createQueryBuilder();
    builder._setResponse({ data: null, error: { message: 'offline' } });
    mockSupabase.from.mockReturnValue(builder);

    expect(await fetchRecentPosts(5)).toEqual(cached);
  });
});

describe('post likes', () => {
  it('reads the signed-in diner likes', async () => {
    const eq = jest.fn().mockResolvedValue({
      data: [{ post_id: 'p1' }, { post_id: 'p2' }],
      error: null,
    });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({ eq }),
    } as any);

    await expect(fetchMyPostLikes('u1')).resolves.toEqual(['p1', 'p2']);
    expect(mockSupabase.from).toHaveBeenCalledWith('post_likes');
    expect(eq).toHaveBeenCalledWith('user_id', 'u1');
  });

  it('inserts a like and treats a duplicate as already liked', async () => {
    const insert = jest.fn().mockResolvedValue({ error: { code: '23505', message: 'duplicate' } });
    mockSupabase.from.mockReturnValue({ insert } as any);

    await expect(setPostLike('u1', 'p1', true)).resolves.toBeUndefined();
    expect(insert).toHaveBeenCalledWith({ user_id: 'u1', post_id: 'p1' });
  });

  it('deletes the diner like', async () => {
    const eqPost = jest.fn().mockResolvedValue({ error: null });
    const eqUser = jest.fn().mockReturnValue({ eq: eqPost });
    mockSupabase.from.mockReturnValue({
      delete: jest.fn().mockReturnValue({ eq: eqUser }),
    } as any);

    await setPostLike('u1', 'p1', false);
    expect(eqUser).toHaveBeenCalledWith('user_id', 'u1');
    expect(eqPost).toHaveBeenCalledWith('post_id', 'p1');
  });

  it('throws when the like cannot be saved', async () => {
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockResolvedValue({ error: { code: '42501', message: 'denied' } }),
    } as any);

    await expect(setPostLike('u1', 'p1', true)).rejects.toThrow('Failed to update like');
  });
});

describe('deleteOwnPost', () => {
  it('deletes the diner post', async () => {
    const eqUser = jest.fn().mockReturnValue({
      select: jest.fn().mockResolvedValue({ data: [{ id: 'p1' }], error: null }),
    });
    const eqId = jest.fn().mockReturnValue({ eq: eqUser });
    mockSupabase.from.mockReturnValue({
      delete: jest.fn().mockReturnValue({ eq: eqId }),
    } as any);

    await deleteOwnPost('u1', 'p1');
    expect(eqId).toHaveBeenCalledWith('id', 'p1');
    expect(eqUser).toHaveBeenCalledWith('user_id', 'u1');
  });

  it('throws when the post was not removed', async () => {
    mockSupabase.from.mockReturnValue({
      delete: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            select: jest.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      }),
    } as any);

    await expect(deleteOwnPost('u1', 'p1')).rejects.toThrow('post not found');
  });
});

describe('fetchDinerProfile', () => {
  it('loads only the public diner fields', async () => {
    const maybeSingle = jest.fn().mockResolvedValue({
      data: {
        id: 'u2',
        display_name: 'Sam',
        city: 'Austin',
        best_value_score: '120',
        total_scans: 4,
        hidden_at: null,
      },
      error: null,
    });
    const select = jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({ maybeSingle }),
    });
    mockSupabase.from.mockReturnValue({ select } as any);

    await expect(fetchDinerProfile('u2')).resolves.toEqual({
      id: 'u2',
      display_name: 'Sam',
      city: 'Austin',
      best_value_score: 120,
      total_scans: 4,
      hidden_at: null,
    });
    expect(select).toHaveBeenCalledWith('id, display_name, city, best_value_score, total_scans, hidden_at');
  });
});

describe('fetchFollowCounts', () => {
  it('counts followers and following without loading the rows', async () => {
    const eqFollowers = jest.fn().mockResolvedValue({ count: 3, error: null });
    const eqFollowing = jest.fn().mockResolvedValue({ count: 1, error: null });
    mockSupabase.from
      .mockReturnValueOnce({
        select: jest.fn().mockReturnValue({ eq: eqFollowers }),
      } as any)
      .mockReturnValueOnce({
        select: jest.fn().mockReturnValue({ eq: eqFollowing }),
      } as any);

    await expect(fetchFollowCounts('u2')).resolves.toEqual({ followers: 3, following: 1 });
    expect(eqFollowers).toHaveBeenCalledWith('following_id', 'u2');
    expect(eqFollowing).toHaveBeenCalledWith('follower_id', 'u2');
  });
});

describe('follows', () => {
  it('rejects following yourself', async () => {
    mockSupabase.from.mockClear();
    await expect(setFollow('u1', 'u1', true)).rejects.toThrow('cannot follow yourself');
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('inserts a follow and treats a duplicate as already following', async () => {
    const insert = jest.fn().mockResolvedValue({ error: { code: '23505', message: 'duplicate' } });
    mockSupabase.from.mockReturnValue({ insert } as any);
    await expect(setFollow('u1', 'u2', true)).resolves.toBeUndefined();
    expect(insert).toHaveBeenCalledWith({ follower_id: 'u1', following_id: 'u2' });
  });

  it('reads who the diner follows', async () => {
    const eq = jest.fn().mockResolvedValue({
      data: [{ following_id: 'u2' }],
      error: null,
    });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({ eq }),
    } as any);
    await expect(fetchFollowing('u1')).resolves.toEqual(['u2']);
    expect(eq).toHaveBeenCalledWith('follower_id', 'u1');
  });

  it('loads a following feed with its own cache key', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: [{ id: 'p1', caption: 'Shared' }], error: null });
    mockSupabase.from.mockReturnValue(builder);

    await fetchRecentPosts(5, { authorIds: ['u2', 'u3'] });
    expect(builder.in).toHaveBeenCalledWith('user_id', ['u2', 'u3']);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'cache:posts:5:following:u2,u3:start',
      expect.any(String)
    );
  });
});

describe('post comments', () => {
  it('rejects a blank comment before writing', async () => {
    mockSupabase.from.mockClear();
    await expect(createPostComment('u1', 'p1', '   ')).rejects.toThrow('comment body required');
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('inserts a trimmed comment', async () => {
    const single = jest.fn().mockResolvedValue({
      data: { id: 'c1', body: 'Worth it', display_name: 'Ada' },
      error: null,
    });
    const insert = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({ single }),
    });
    mockSupabase.from.mockReturnValue({ insert } as any);

    await expect(createPostComment('u1', 'p1', '  Worth it  ')).resolves.toMatchObject({
      id: 'c1',
    });
    expect(insert).toHaveBeenCalledWith({ user_id: 'u1', post_id: 'p1', body: 'Worth it' });
  });

  it('loads a thread oldest first', async () => {
    const limit = jest.fn().mockResolvedValue({
      data: [{ id: 'c1', body: 'Hi' }],
      error: null,
    });
    const order = jest.fn().mockReturnValue({ limit });
    const eq = jest.fn().mockReturnValue({ order });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({ eq }),
    } as any);

    await expect(fetchPostComments('p1')).resolves.toEqual([{ id: 'c1', body: 'Hi' }]);
    expect(eq).toHaveBeenCalledWith('post_id', 'p1');
    expect(order).toHaveBeenCalledWith('created_at', { ascending: true });
  });

  it('deletes the diner comment', async () => {
    const eqUser = jest.fn().mockResolvedValue({ error: null });
    const eqId = jest.fn().mockReturnValue({ eq: eqUser });
    mockSupabase.from.mockReturnValue({
      delete: jest.fn().mockReturnValue({ eq: eqId }),
    } as any);

    await deleteOwnPostComment('u1', 'c1');
    expect(eqId).toHaveBeenCalledWith('id', 'c1');
    expect(eqUser).toHaveBeenCalledWith('user_id', 'u1');
  });
});

describe('notifications', () => {
  it('loads the actor name and counts unread rows', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'n1',
          user_id: 'u1',
          actor_id: 'u2',
          kind: 'like',
          post_id: 'p1',
          created_at: '2026-12-18T00:00:00.000Z',
          read_at: null,
          actor_name: 'Sam',
        },
      ],
      error: null,
    });

    await expect(fetchNotifications('u1')).resolves.toEqual([
      expect.objectContaining({ id: 'n1', actor_name: 'Sam', kind: 'like' }),
    ]);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_my_notifications', {
      p_limit: 30,
      p_cursor_created_at: null,
      p_cursor_id: null,
    });

    mockSupabase.rpc.mockResolvedValueOnce({ data: 2, error: null });
    await expect(fetchUnreadNotificationCount('u1')).resolves.toBe(2);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('unread_notification_count');
  });

  it('marks only the shown unread rows read', async () => {
    const unread = jest.fn().mockResolvedValue({ error: null });
    const inIds = jest.fn().mockReturnValue({ is: unread });
    const eq = jest.fn().mockReturnValue({ in: inIds });
    const update = jest.fn().mockReturnValue({ eq });
    mockSupabase.from.mockReturnValueOnce({ update } as any);

    await markNotificationsRead('u1', ['n1', 'n2']);
    expect(eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(inIds).toHaveBeenCalledWith('id', ['n1', 'n2']);
    expect(unread).toHaveBeenCalledWith('read_at', null);
  });
});

describe('exportUserData', () => {
  it('bundles the user, receipts, items, badges, and posts', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: { id: 'u1', display_name: 'Ada' },
      error: null,
    });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'users') {
        throw new Error('export should load the owner profile through get_own_profile');
      }
      if (table === 'receipts') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ id: 'r1', user_id: 'u1' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'line_items') {
        return {
          select: jest.fn().mockReturnValue({
            in: jest.fn().mockResolvedValue({
              data: [{ id: 'li1', receipt_id: 'r1' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'user_badges') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ badge_id: 'b1', earned_at: '2026-01-01' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'restaurant_favorites') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ restaurant_key: 'taco bell', restaurant_name: 'Taco Bell', created_at: '2026-12-17' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'notifications') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({ data: [], error: null }),
          }),
        } as any;
      }
      if (table === 'notification_preferences') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        } as any;
      }
      if (table === 'user_follows') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ following_id: 'u2', created_at: '2026-12-17' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'post_comments') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ id: 'c1', post_id: 'p1', body: 'Worth it', display_name: 'Ada' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'post_likes') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ post_id: 'p1' }],
              error: null,
            }),
          }),
        } as any;
      }
      if (table === 'user_budgets') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              maybeSingle: jest.fn().mockResolvedValue({
                data: { monthly_amount: 250 },
                error: null,
              }),
            }),
          }),
        } as any;
      }
      return {
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockResolvedValue({
            data: [{ id: 'p1', caption: 'score' }],
            error: null,
          }),
        }),
      } as any;
    });

    const result = await exportUserData('u1');

    expect(result.user.display_name).toBe('Ada');
    expect(result.receipts).toHaveLength(1);
    expect(result.line_items).toHaveLength(1);
    expect(result.earned_badges[0].badge_id).toBe('b1');
    expect(result.posts[0].caption).toBe('score');
    expect(result.post_likes).toEqual([{ post_id: 'p1' }]);
    expect(result.post_comments[0]?.body).toBe('Worth it');
    expect(result.user_follows).toEqual([{ following_id: 'u2', created_at: '2026-12-17' }]);
    expect(result.restaurant_favorites[0]?.restaurant_key).toBe('taco bell');
    expect(result.monthly_budget).toBe(250);
  });

  it('skips line items when the user has no receipts', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: { id: 'u1' }, error: null });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'users') {
        throw new Error('export should load the owner profile through get_own_profile');
      }
      if (table === 'line_items') {
        throw new Error('should not load line items');
      }
      if (table === 'user_budgets') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        } as any;
      }
      if (table === 'notification_preferences') {
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        } as any;
      }
      return {
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockResolvedValue({ data: [], error: null }),
        }),
      } as any;
    });

    const result = await exportUserData('u1');
    expect(result.line_items).toEqual([]);
    expect(result.receipts).toEqual([]);
  });

  it('throws on error', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'denied' } });

    await expect(exportUserData('u1')).rejects.toThrow('Failed to export user data');
  });
});

describe('deleteOwnAccount', () => {
  it('calls the delete_own_account function', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    await expect(deleteOwnAccount()).resolves.toBeUndefined();
    expect(mockSupabase.rpc).toHaveBeenCalledWith('delete_own_account');
  });

  it('throws when the function fails', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'missing function' } });
    await expect(deleteOwnAccount()).rejects.toThrow('Failed to delete account');
  });
});

describe('AsyncStorage cache fallback', () => {
  it('fetchRecentReceipts caches on success', async () => {
    const mockReceipts = [{ id: '1', restaurant_name: 'Test' }];

    const limitMock = jest.fn().mockResolvedValue({
      data: mockReceipts,
      error: null,
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit: limitMock,
          }),
        }),
      }),
    } as any);

    await fetchRecentReceipts('user-123');

    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'cache:receipts:user-123',
      JSON.stringify(mockReceipts)
    );
  });

  it('fetchRecentReceipts falls back to cache on error', async () => {
    const cachedData = [{ id: '1', restaurant_name: 'Cached' }];
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cachedData));

    const limitMock = jest.fn().mockResolvedValue({
      data: null,
      error: { message: 'network error' },
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit: limitMock,
          }),
        }),
      }),
    } as any);

    const result = await fetchRecentReceipts('user-123');

    expect(result).toEqual(cachedData);
  });

  it('fetchRecentReceipts throws when no cache and error', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);

    const limitMock = jest.fn().mockResolvedValue({
      data: null,
      error: { message: 'network error' },
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit: limitMock,
          }),
        }),
      }),
    } as any);

    await expect(fetchRecentReceipts('user-123')).rejects.toThrow('Failed to fetch receipts');
  });

  it('fetchUserBadges falls back to cache on error', async () => {
    const cachedBadges = [{ id: 'b1', name: 'Cached Badge', earned: true }];
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cachedBadges));

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'network error' },
        }),
      }),
    } as any);

    const result = await fetchUserBadges('user-123');

    expect(result).toEqual(cachedBadges);
  });

  it('fetchLeaderboard falls back to cache on error', async () => {
    const cachedEntries = [{ rank: 1, user: { id: 'u1' }, best_score: 200, total_scans: 5 }];
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cachedEntries));

    mockSupabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'network error' },
    });

    const result = await fetchLeaderboard('weekly', 50, 'Austin', 20);

    expect(AsyncStorage.getItem).toHaveBeenCalledWith('cache:leaderboard:weekly:Austin:50:20');
    expect(result).toEqual(cachedEntries);
  });
});
