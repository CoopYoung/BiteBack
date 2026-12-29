import {
  DEMO_USER_ID,
  demoActionReports,
  demoDismissReports,
  demoHideTarget,
  demoIsModerator,
  demoListOpenReports,
  demoMyBlocks,
  demoRecentPosts,
  demoSetBlock,
  demoSignIn,
  demoSubmitReport,
  demoUnhideTarget,
  resetDemoState,
} from '@/lib/demo';

describe('demo moderation', () => {
  beforeEach(() => {
    resetDemoState();
    demoSignIn('ada@example.com');
  });

  it('lets a diner report another diner post and hides blocked authors', () => {
    const report = demoSubmitReport({
      reporterId: DEMO_USER_ID,
      targetType: 'post',
      targetId: 'demo-p2',
      reason: 'spam',
      note: null,
    });
    expect(report.status).toBe('open');
    expect(() =>
      demoSubmitReport({
        reporterId: DEMO_USER_ID,
        targetType: 'post',
        targetId: 'demo-p1',
        reason: 'spam',
        note: null,
      }),
    ).toThrow(/own content/);

    demoSetBlock(DEMO_USER_ID, 'demo-sam', true);
    expect(demoMyBlocks(DEMO_USER_ID)).toEqual(['demo-sam']);
    expect(demoRecentPosts(10).some((post) => post.id === 'demo-p2')).toBe(false);
    demoSetBlock(DEMO_USER_ID, 'demo-sam', false);
    expect(demoRecentPosts(10).some((post) => post.id === 'demo-p2')).toBe(true);
  });

  it('opens the review queue only for the demo moderator', () => {
    demoSubmitReport({
      reporterId: DEMO_USER_ID,
      targetType: 'post',
      targetId: 'demo-p2',
      reason: 'harassment',
      note: 'rude',
    });
    expect(demoIsModerator()).toBe(false);
    expect(() => demoListOpenReports(20, 0)).toThrow(/permission denied/);

    demoSignIn('moderator@example.com');
    expect(demoIsModerator()).toBe(true);
    const queue = demoListOpenReports(20, 0);
    expect(queue[0]?.target_id).toBe('demo-p2');
    demoHideTarget('post', 'demo-p2');
    demoUnhideTarget('post', 'demo-p2');
    demoDismissReports('post', 'demo-p2');
    expect(demoListOpenReports(20, 0)).toEqual([]);
    demoActionReports('post', 'demo-p2');
  });
});
