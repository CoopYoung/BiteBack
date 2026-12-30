import {
  groupNotifications,
  notificationKindEnabled,
  notificationTargetUnavailable,
  notificationText,
  defaultNotificationPreferences,
} from '@/lib/notifications';
import type { AppNotification } from '@/types';

function note(partial: Partial<AppNotification> & Pick<AppNotification, 'id' | 'kind'>): AppNotification {
  return {
    user_id: 'u1',
    actor_id: 'u2',
    post_id: 'p1',
    created_at: '2026-12-18T00:00:00.000Z',
    read_at: null,
    actor_name: 'Sam',
    ...partial,
  };
}

describe('notification text', () => {
  it('names the actor and the action', () => {
    expect(notificationText('like', 'Sam')).toBe('Sam liked your score');
    expect(notificationText('comment', 'Sam')).toBe('Sam commented on your score');
    expect(notificationText('follow', '  ')).toBe('A diner followed you');
    expect(notificationText('go_verdict', 'Sam', 'Taco Stand')).toBe('Sam said Go at Taco Stand');
    expect(notificationText('like', 'Alex', null, 4)).toBe('Alex and 3 others liked your score');
    expect(notificationText('budget_reminder', 'BiteBack')).toBe('You may go over your monthly budget');
    expect(notificationText('bitter_trend', 'BiteBack', 'Taco Stand')).toBe(
      'Score changed at Taco Stand',
    );
    expect(
      notificationText('bitter_trend', 'BiteBack', 'Taco Stand', 'Taco Stand moved to Solid'),
    ).toBe('Taco Stand moved to Solid');
    expect(
      notificationText(
        'dish_trend',
        'BiteBack',
        'Crowd Kitchen',
        'Chicken burrito at Crowd Kitchen moved to Sweet deal',
      ),
    ).toBe('Chicken burrito at Crowd Kitchen moved to Sweet deal');
  });
});

describe('notification grouping', () => {
  it('groups likes on the same post', () => {
    const groups = groupNotifications([
      note({ id: 'n1', kind: 'like', actor_name: 'Alex' }),
      note({ id: 'n2', kind: 'like', actor_id: 'u3', actor_name: 'Sam' }),
      note({ id: 'n3', kind: 'follow', post_id: null, actor_name: 'Lee' }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.actor_count).toBe(2);
    expect(groups[0]?.ids).toEqual(['n1', 'n2']);
    expect(groups[1]?.kind).toBe('follow');
  });

  it('treats a missing or hidden post as unavailable', () => {
    const [missing] = groupNotifications([
      note({ id: 'n1', kind: 'comment', post_id: null, post_missing: true }),
    ]);
    expect(notificationTargetUnavailable(missing!)).toBe(true);
    const [hidden] = groupNotifications([
      note({ id: 'n2', kind: 'like', post_hidden: true }),
    ]);
    expect(notificationTargetUnavailable(hidden!)).toBe(true);
    const [follow] = groupNotifications([
      note({ id: 'n3', kind: 'follow', post_id: null, actor_id: null }),
    ]);
    expect(notificationTargetUnavailable(follow!)).toBe(true);
    const [trend] = groupNotifications([
      note({ id: 'n4', kind: 'bitter_trend', restaurant_name: null, actor_id: null }),
    ]);
    expect(notificationTargetUnavailable(trend!)).toBe(true);
    const [notice] = groupNotifications([
      note({ id: 'n5', kind: 'content_hidden', post_id: null }),
    ]);
    expect(notificationTargetUnavailable(notice!)).toBe(false);
  });
});

describe('notification preferences', () => {
  it('keeps moderation notices on when likes are off', () => {
    const prefs = { ...defaultNotificationPreferences('u1'), likes: false };
    expect(notificationKindEnabled(prefs, 'like')).toBe(false);
    expect(notificationKindEnabled(prefs, 'moderation')).toBe(true);
    expect(notificationKindEnabled(prefs, 'account_security')).toBe(true);
    expect(notificationKindEnabled(prefs, 'content_hidden')).toBe(true);
    expect(notificationKindEnabled(prefs, 'comment')).toBe(true);
    expect(notificationKindEnabled({ ...prefs, comments: false }, 'comment')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, follows: false }, 'follow')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, go_verdicts: false }, 'go_verdict')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, bitter_trends: false }, 'bitter_trend')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, saved_changes: false }, 'bitter_trend')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, saved_changes: false }, 'dish_trend')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, saved_changes: false }, 'saved_price_change')).toBe(false);
    expect(notificationKindEnabled({ ...prefs, budget_reminders: false }, 'budget_reminder')).toBe(false);
  });

  it('uses the stored body for a moderation notice', () => {
    expect(
      notificationText(
        'content_hidden',
        'Sam',
        null,
        'Your review of Crowd Kitchen was hidden for spam. You can appeal.',
      ),
    ).toBe('Your review of Crowd Kitchen was hidden for spam. You can appeal.');
  });
});
