import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import {
  subscribeToBadges,
  subscribeToLeaderboard,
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
