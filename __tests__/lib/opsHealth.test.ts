import {
  formatOpsHealthWhen,
  opsHealthBarWidth,
  opsHealthMaxCount,
  opsHealthPeriod,
  opsHealthPeriodLabel,
  opsHealthScanTotal,
  parseOpsHealth,
} from '@/lib/opsHealth';

describe('opsHealth helpers', () => {
  it('clamps the period to 1, 7, or 30 days', () => {
    expect(opsHealthPeriod(1)).toBe(1);
    expect(opsHealthPeriod(30)).toBe(30);
    expect(opsHealthPeriod(14)).toBe(7);
    expect(opsHealthPeriod(null)).toBe(7);
    expect(opsHealthPeriodLabel(1)).toBe('24h');
    expect(opsHealthPeriodLabel(7)).toBe('7d');
    expect(opsHealthPeriodLabel(30)).toBe('30d');
  });

  it('parses aggregate health without keeping unexpected fields', () => {
    const parsed = parseOpsHealth({
      days: 1,
      errors_by_day: [{ day: '2026-12-29', count: '4' }],
      top_errors: [{ fingerprint: 'abc', message: 'Network request failed extra text that is long enough to trim past eighty characters!!!!', count: 2 }],
      scans_by_day: [
        {
          day: '2026-12-29',
          fresh_scans: 3,
          cached_scans: 1,
          refunded_scans: 1,
          users_at_limit: 0,
        },
      ],
      global_scans_today: 12,
      global_scan_cap: 2000,
      open_reports: 2,
      pending_appeals: 1,
      pending_score_flags: 1,
      auto_hidden_items: 4,
      exports_by_day: [{ day: '2026-12-29', count: 2 }],
      last_cleanup_app_errors: '2026-12-28T03:00:00.000Z',
      last_cleanup_read_notifications: null,
      last_refresh_bitter_scores: '2026-12-29T12:00:00.000Z',
      score_refresh_dirty_cities: 2,
      score_refresh_stale: true,
      user_id: 'should-not-appear',
    });
    expect(parsed.days).toBe(1);
    expect(parsed.errors_by_day).toEqual([{ day: '2026-12-29', count: 4 }]);
    expect(parsed.top_errors[0]?.message.length).toBeLessThanOrEqual(80);
    expect(parsed.scans_by_day[0]?.fresh_scans).toBe(3);
    expect(parsed.last_cleanup_read_notifications).toBeNull();
    expect(parsed.last_refresh_bitter_scores).toBe('2026-12-29T12:00:00.000Z');
    expect(parsed.score_refresh_dirty_cities).toBe(2);
    expect(parsed.score_refresh_stale).toBe(true);
    expect(parsed).not.toHaveProperty('user_id');
  });

  it('builds bar widths and scan totals', () => {
    expect(opsHealthBarWidth(0, 10)).toBe('0%');
    expect(opsHealthBarWidth(5, 10)).toBe('50%');
    expect(opsHealthMaxCount([{ count: 2 }, { count: 9 }])).toBe(9);
    expect(
      opsHealthScanTotal({
        day: '2026-12-29',
        fresh_scans: 3,
        cached_scans: 2,
        refunded_scans: 1,
        users_at_limit: 4,
      }),
    ).toBe(6);
    expect(formatOpsHealthWhen(null)).toBe('Never');
    expect(formatOpsHealthWhen('not-a-date')).toBe('Never');
    expect(formatOpsHealthWhen('2026-12-28T03:00:00.000Z')).toMatch(/Dec/);
  });
});
