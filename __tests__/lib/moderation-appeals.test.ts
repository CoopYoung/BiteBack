import {
  appealDecisionCopy,
  appealReason,
  hiddenNoticeCopy,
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
});
