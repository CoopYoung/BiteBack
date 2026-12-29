import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import { demoGetOpsHealth, isDemoMode } from '@/lib/demo';
import { opsHealthPeriod, parseOpsHealth } from '@/lib/opsHealth';
import type { OpsHealth, OpsHealthPeriod } from '@/types';

export async function fetchOpsHealth(days: number = 7): Promise<OpsHealth> {
  const period: OpsHealthPeriod = opsHealthPeriod(days);
  if (isDemoMode()) return demoGetOpsHealth(period);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('get_ops_health', { p_days: period });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return parseOpsHealth(data, period);
  } catch (error) {
    throw new Error(
      `Could not load app health: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
