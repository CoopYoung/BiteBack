import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchOpsHealth } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('ops health API', () => {
  it('asks get_ops_health with the selected period', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: {
        days: 7,
        errors_by_day: [{ day: '2026-12-29', count: 2 }],
        top_errors: [],
        scans_by_day: [],
        global_scans_today: 10,
        global_scan_cap: 2000,
        open_reports: 1,
        pending_appeals: 0,
        pending_score_flags: 0,
        auto_hidden_items: 0,
        exports_by_day: [],
        last_cleanup_app_errors: null,
        last_cleanup_read_notifications: null,
      },
      error: null,
    });

    await expect(fetchOpsHealth(7)).resolves.toMatchObject({
      days: 7,
      global_scans_today: 10,
      open_reports: 1,
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_ops_health', { p_days: 7 });
  });

  it('surfaces a permission error', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'permission denied' },
    });
    await expect(fetchOpsHealth(1)).rejects.toThrow(/Could not load app health/);
  });
});
