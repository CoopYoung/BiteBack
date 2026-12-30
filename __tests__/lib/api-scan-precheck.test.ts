import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { recordScanPrecheck } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('scan precheck telemetry', () => {
  it('logs the outcome without sending an image', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: null });
    await recordScanPrecheck('warn');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('log_scan_precheck', { p_outcome: 'warn' });
  });

  it('does not throw when the metric write fails', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } });
    await expect(recordScanPrecheck('retake')).resolves.toBeUndefined();
  });
});
