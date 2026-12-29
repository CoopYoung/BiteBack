import { notificationText } from '@/lib/notifications';

describe('notification text', () => {
  it('names the actor and the action', () => {
    expect(notificationText('like', 'Sam')).toBe('Sam liked your score');
    expect(notificationText('comment', 'Sam')).toBe('Sam commented on your score');
    expect(notificationText('follow', '  ')).toBe('A diner followed you');
    expect(notificationText('go_verdict', 'Sam', 'Taco Stand')).toBe('Sam said Go at Taco Stand');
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
