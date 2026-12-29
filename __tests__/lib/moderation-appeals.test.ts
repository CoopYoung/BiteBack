import {
  appealDecisionCopy,
  appealReason,
  hiddenNoticeCopy,
  moderationActorLabel,
} from '@/lib/moderation';

describe('moderation notice copy', () => {
  it('names the hidden review, the reason, and the appeal path', () => {
    expect(
      hiddenNoticeCopy({
        targetType: 'review',
        hidden: true,
        reason: 'spam',
        restaurantName: 'Crowd Kitchen',
      }),
    ).toBe('Your review of Crowd Kitchen was hidden for spam. You can appeal.');
  });

  it('says a moderator hid the item when there is no report reason', () => {
    expect(
      hiddenNoticeCopy({
        targetType: 'review',
        hidden: true,
        restaurantName: 'Crowd Kitchen',
      }),
    ).toBe('Your review of Crowd Kitchen was hidden by a moderator. You can appeal.');
  });

  it('gives every report reason a plain label', () => {
    expect(
      hiddenNoticeCopy({ targetType: 'comment', hidden: true, reason: 'harassment' }),
    ).toBe('Your comment was hidden for harassment. You can appeal.');
    expect(
      hiddenNoticeCopy({ targetType: 'comment', hidden: true, reason: 'inappropriate' }),
    ).toBe('Your comment was hidden for inappropriate content. You can appeal.');
    expect(
      hiddenNoticeCopy({ targetType: 'comment', hidden: true, reason: 'false_info' }),
    ).toBe('Your comment was hidden for false info. You can appeal.');
    expect(
      hiddenNoticeCopy({ targetType: 'comment', hidden: true, reason: 'other' }),
    ).toBe('Your comment was hidden for another reason. You can appeal.');
  });

  it('says when a hidden item is visible again', () => {
    expect(
      hiddenNoticeCopy({
        targetType: 'comment',
        hidden: false,
      }),
    ).toBe('Your comment is visible again.');
  });

  it('writes appeal decision copy without reporter names', () => {
    expect(
      appealDecisionCopy({
        targetType: 'review',
        restored: true,
        restaurantName: 'Crowd Kitchen',
        note: 'Restored after review',
      }),
    ).toBe('Your review of Crowd Kitchen is visible again after your appeal. Note: Restored after review');
  });

  it('rejects a blank or oversized appeal reason', () => {
    expect(() => appealReason('   ')).toThrow(/short reason/);
    expect(() => appealReason('x'.repeat(501))).toThrow(/too long/);
    expect(appealReason('  It was a real lunch.  ')).toBe('It was a real lunch.');
  });

  it('labels automatic hides separately from a deleted moderator', () => {
    expect(
      moderationActorLabel({ actor_id: null, actor_name: null, automatic: true }),
    ).toBe('Automatic (report threshold)');
    expect(
      moderationActorLabel({
        actor_id: null,
        actor_name: null,
        automatic: true,
        action: 'score_flag',
      }),
    ).toBe('System');
    expect(
      moderationActorLabel({
        actor_id: null,
        actor_name: null,
        automatic: false,
        actor_deleted: true,
      }),
    ).toBe('Deleted account');
    expect(
      moderationActorLabel({
        actor_id: null,
        actor_name: null,
        automatic: false,
        actor_deleted: false,
      }),
    ).toBe('System');
    expect(
      moderationActorLabel({ actor_id: 'mod-1', actor_name: 'Riley', automatic: false }),
    ).toBe('Riley');
  });
});
