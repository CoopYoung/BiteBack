import {
  DEMO_USER_ID,
  demoDecideAppeal,
  demoListModerationActions,
  demoListOpenAppeals,
  demoListOwnAppeals,
  demoNotifications,
  demoSignIn,
  demoSubmitAppeal,
  resetDemoState,
} from '@/lib/demo';

describe('demo appeals and notices', () => {
  beforeEach(() => {
    resetDemoState();
    demoSignIn('ada@example.com');
  });

  it('seeds a hidden-review notice the author can appeal', () => {
    const notes = demoNotifications(DEMO_USER_ID, 10);
    expect(notes[0]?.body).toBe(
      'Your review of Crowd Kitchen (sample) was hidden for spam. You can appeal.',
    );
    const appeal = demoSubmitAppeal({
      targetType: 'review',
      targetId: 'demo-rev-crowd-ada',
      reason: 'This was a real lunch visit.',
    });
    expect(appeal.status).toBe('open');
    expect(demoListOwnAppeals()).toHaveLength(1);
    expect(() =>
      demoSubmitAppeal({
        targetType: 'review',
        targetId: 'demo-rev-crowd-ada',
        reason: 'Again',
      }),
    ).toThrow(/already appealed/);
  });

  it('lets the demo moderator restore an appeal and read the log', () => {
    demoSignIn('moderator@example.com');
    const queue = demoListOpenAppeals(20, 0);
    expect(queue.length).toBeGreaterThan(0);
    demoDecideAppeal(queue[0]!.id, 'restored', 'Looks fine');
    expect(demoListOpenAppeals(20, 0).some((row) => row.id === queue[0]!.id)).toBe(false);
    expect(demoListModerationActions('appeal_restore', 'appeal', 20, 0).length).toBeGreaterThan(0);
    const autoHide = demoListModerationActions('hide', 'post', 20, 0).find(
      (row) => row.id === 'demo-action-hide-post',
    );
    expect(autoHide?.automatic).toBe(true);
    expect(autoHide?.actor_id).toBeNull();
  });
});
