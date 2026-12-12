import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import {
  subscribeToBadges,
  subscribeToLeaderboard,
  subscribeToOwnProfile,
  subscribeToPosts,
  subscribeToReceiptDetail,
  subscribeToUserReceipts,
  subscribeToUserTable,
} from '@/lib/services/realtime';

interface ChannelMock {
  on: jest.Mock;
  subscribe: jest.Mock;
}

function lastChannel(): ChannelMock {
  const channels = mockSupabase.channel.mock.results;
  const channel = channels[channels.length - 1]?.value as ChannelMock | undefined;
  if (!channel) {
    throw new Error('expected supabase.channel to be called');
  }
  return channel;
}

beforeEach(() => {
  const channel = mockSupabase.channel() as ChannelMock;
  channel.on.mockClear();
  channel.subscribe.mockClear();
  mockSupabase.channel.mockClear();
  mockSupabase.removeChannel.mockClear();
});

describe('subscribeToUserTable', () => {
  it('filters to the user and unsubscribes', () => {
    const onchange = jest.fn();
    const unsubscribe = subscribeToUserTable('receipts', 'user-1', onchange);
    const channel = lastChannel();

    expect(mockSupabase.channel).toHaveBeenCalledWith('receipts:user-1');
    expect(channel.on.mock.calls[0]?.[1]).toEqual({
      event: '*',
      schema: 'public',
      table: 'receipts',
      filter: 'user_id=eq.user-1',
    });

    const handler = channel.on.mock.calls[0]?.[2] as (payload: {
      eventType: string;
      new: { id: string };
      old: Record<string, unknown>;
    }) => void;
    handler({ eventType: 'INSERT', new: { id: 'r1' }, old: {} });
    expect(onchange).toHaveBeenCalledWith({
      eventType: 'INSERT',
      new: { id: 'r1' },
      old: {},
    });

    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });
});

describe('subscribeToLeaderboard', () => {
  it('listens for user updates and unsubscribes', () => {
    const onchange = jest.fn();
    const unsubscribe = subscribeToLeaderboard(onchange);
    const channel = lastChannel();

    expect(mockSupabase.channel).toHaveBeenCalledWith('leaderboard');
    expect(channel.on.mock.calls[0]?.[1]).toMatchObject({
      event: 'UPDATE',
      table: 'users',
    });

    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });
});

describe('subscribeToBadges', () => {
  it('reports the earned badge id and unsubscribes', () => {
    const onBadgeEarned = jest.fn();
    const unsubscribe = subscribeToBadges('user-1', onBadgeEarned);
    const channel = lastChannel();

    expect(mockSupabase.channel).toHaveBeenCalledWith('badges:user-1');
    const handler = channel.on.mock.calls[0]?.[2] as (payload: {
      new: { badge_id: string };
    }) => void;
    handler({ new: { badge_id: 'badge-1' } });
    expect(onBadgeEarned).toHaveBeenCalledWith('badge-1');

    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });
});

describe('broader realtime subscriptions', () => {
  it('refreshes when one of the user receipts changes', () => {
    const handlers: Array<() => void> = [];
    const channel = {
      on: jest.fn(),
      subscribe: jest.fn().mockReturnThis(),
    };
    channel.on.mockImplementation((_event: string, _filter: unknown, callback: () => void) => {
      handlers.push(callback);
      return channel;
    });
    mockSupabase.channel.mockReturnValue(channel);
    const onchange = jest.fn();

    const unsubscribe = subscribeToUserReceipts('user-1', onchange);

    expect(mockSupabase.channel).toHaveBeenCalledWith('receipts:user-1');
    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'receipts', filter: 'user_id=eq.user-1' }),
      expect.any(Function)
    );
    handlers[0]?.();
    expect(onchange).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });

  it('listens to every community post and to this profile row', () => {
    const channel = {
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    };
    mockSupabase.channel.mockReturnValue(channel);

    subscribeToPosts(jest.fn());
    expect(mockSupabase.channel).toHaveBeenCalledWith('posts:community');
    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'posts' }),
      expect.any(Function)
    );

    subscribeToOwnProfile('user-1', jest.fn());
    expect(mockSupabase.channel).toHaveBeenCalledWith('profile:user-1');
    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'users', filter: 'id=eq.user-1' }),
      expect.any(Function)
    );
  });

  it('subscribes to the open receipt and its line items', () => {
    const channel = {
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    };
    mockSupabase.channel.mockReturnValue(channel);

    const unsubscribe = subscribeToReceiptDetail('receipt-1', jest.fn());

    expect(mockSupabase.channel).toHaveBeenCalledWith('receipt:receipt-1');
    expect(mockSupabase.channel).toHaveBeenCalledWith('receipt-items:receipt-1');
    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'line_items', filter: 'receipt_id=eq.receipt-1' }),
      expect.any(Function)
    );
    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalledTimes(2);
  });
});
