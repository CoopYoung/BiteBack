import { demoGetOpsHealth, demoIsModerator, demoSignIn, resetDemoState } from '@/lib/demo';

describe('demo ops health', () => {
  beforeEach(() => {
    resetDemoState();
  });

  it('denies a regular demo diner', () => {
    demoSignIn('ada@sample.test');
    expect(demoIsModerator()).toBe(false);
    expect(() => demoGetOpsHealth(7)).toThrow(/permission denied/);
  });

  it('returns sample counts for a demo moderator and a demo admin', () => {
    demoSignIn('moderator@sample.test');
    const week = demoGetOpsHealth(7);
    expect(week.days).toBe(7);
    expect(week.errors_by_day).toHaveLength(7);
    expect(week.scans_by_day[0]?.fresh_scans).toBeGreaterThan(0);
    expect(week.global_scan_cap).toBe(2000);
    expect(week.precheck_retaken).toBeGreaterThan(0);
    expect(week.top_errors[0]?.message).toBe('Network request failed');

    demoSignIn('admin@sample.test');
    expect(demoIsModerator()).toBe(true);
    expect(demoGetOpsHealth(1).errors_by_day).toHaveLength(1);
    expect(demoGetOpsHealth(30).exports_by_day).toHaveLength(30);
  });
});
