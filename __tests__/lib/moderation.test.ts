import {
  isContentReportReason,
  isContentReportTarget,
  isHidden,
  reportNote,
  REPORT_NOTE_MAX,
} from '@/lib/moderation';

describe('moderation helpers', () => {
  it('accepts the fixed report reasons and targets', () => {
    expect(isContentReportReason('spam')).toBe(true);
    expect(isContentReportReason('false_info')).toBe(true);
    expect(isContentReportReason('nope')).toBe(false);
    expect(isContentReportTarget('post')).toBe(true);
    expect(isContentReportTarget('user')).toBe(true);
    expect(isContentReportTarget('receipt')).toBe(false);
  });

  it('trims and caps a report note', () => {
    expect(reportNote('  ')).toBeNull();
    expect(reportNote('  too loud  ')).toBe('too loud');
    expect(reportNote('x'.repeat(REPORT_NOTE_MAX + 8))?.length).toBe(REPORT_NOTE_MAX);
  });

  it('treats a timestamp as hidden', () => {
    expect(isHidden(null)).toBe(false);
    expect(isHidden('')).toBe(false);
    expect(isHidden('2026-12-29T00:00:00.000Z')).toBe(true);
  });
});
