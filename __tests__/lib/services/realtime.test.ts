import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import { subscribeToBadges, subscribeToLeaderboard } from '@/lib/services/realtime';

describe('realtime subscriptions', () => {
  beforeEach(() => {
    mockSupabase.channel.mockClear();
    mockSupabase.removeChannel.mockClear();
  });

  it('removes the leaderboard channel on unsubscribe', () => {
    const unsubscribe = subscribeToLeaderboard(jest.fn());

    expect(mockSupabase.channel).toHaveBeenCalledWith('leaderboard');
    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });

  it('scopes badge inserts to the user and unsubscribes', () => {
    const unsubscribe = subscribeToBadges('user-1', jest.fn());

    expect(mockSupabase.channel).toHaveBeenCalledWith('badges:user-1');
    unsubscribe();
    expect(mockSupabase.removeChannel).toHaveBeenCalled();
  });
});
