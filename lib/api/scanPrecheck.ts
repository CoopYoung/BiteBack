import { supabase } from '@/lib/supabase';
import { demoRecordScanPrecheck, isDemoMode } from '@/lib/demo';

export const SCAN_PRECHECK_OUTCOMES = ['pass', 'warn', 'override', 'retake'] as const;
export type ScanPrecheckOutcome = (typeof SCAN_PRECHECK_OUTCOMES)[number];

export function isScanPrecheckOutcome(value: string): value is ScanPrecheckOutcome {
  return (SCAN_PRECHECK_OUTCOMES as readonly string[]).includes(value);
}

/**
 * Record whether the on-device photo check warned, and whether the diner
 * retook or overrode it. No image bytes are sent. Failures never block a scan.
 */
export async function recordScanPrecheck(outcome: ScanPrecheckOutcome): Promise<void> {
  if (!isScanPrecheckOutcome(outcome)) return;
  try {
    if (isDemoMode()) {
      demoRecordScanPrecheck(outcome);
      return;
    }
    const { error } = await supabase.rpc('log_scan_precheck', { p_outcome: outcome });
    if (error) throw error;
  } catch {
    // Telemetry must not stop capture, retake, or a paid scan.
  }
}
