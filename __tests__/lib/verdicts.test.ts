import {
  emptyVerdictTally,
  GO_VERDICT_NOTIFY_FANOUT,
  tallyVerdicts,
  verdictNote,
  verdictTallyFromRow,
} from '@/lib/verdicts';

describe('verdict tally math', () => {
  it('counts Go and Avoid and rounds the Go percentage', () => {
    expect(tallyVerdicts([{ verdict: 'go' }, { verdict: 'go' }, { verdict: 'avoid' }])).toEqual({
      goCount: 2,
      avoidCount: 1,
      totalCount: 3,
      goPct: 67,
    });
  });

  it('returns an empty tally when nobody has voted', () => {
    expect(tallyVerdicts([])).toEqual(emptyVerdictTally());
  });

  it('reads the aggregate RPC row', () => {
    expect(
      verdictTallyFromRow({ go_count: '3', avoid_count: 1, total_count: 4, go_pct: '75' }),
    ).toEqual({
      goCount: 3,
      avoidCount: 1,
      totalCount: 4,
      goPct: 75,
    });
  });

  it('caps an optional note at 280 characters', () => {
    expect(verdictNote('  hello  ')).toBe('hello');
    expect(verdictNote('')).toBeNull();
    expect(verdictNote(null)).toBeNull();
    expect(verdictNote('x'.repeat(300))?.length).toBe(280);
  });

  it('caps Go notification fan-out at 500 followers', () => {
    expect(GO_VERDICT_NOTIFY_FANOUT).toBe(500);
  });

  it('treats a missing or invalid percent as empty', () => {
    expect(verdictTallyFromRow({ go_count: 0, avoid_count: 0, total_count: 0, go_pct: null }).goPct).toBeNull();
    expect(verdictTallyFromRow({ go_count: 1, avoid_count: 0, go_pct: 'nope' }).goPct).toBeNull();
    expect(verdictTallyFromRow({ go_count: 1, avoid_count: 1, total_count: 2, go_pct: '' }).goPct).toBeNull();
  });
});
