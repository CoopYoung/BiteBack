export const SCAN_TIMEOUT_MS = 20_000;
export const SCAN_TOTAL_BUDGET_MS = 45_000;
export const SCAN_TIMEOUT_MIN_MS = 1_000;
export const SCAN_TIMEOUT_MAX_MS = 60_000;
export const SCAN_BUDGET_MAX_MS = 120_000;

function parseMs(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function readScanTimeouts(env: Record<string, string | undefined>): {
  timeoutMs: number;
  totalBudgetMs: number;
} {
  const timeoutMs = parseMs(env.VISION_TIMEOUT_MS, SCAN_TIMEOUT_MS, SCAN_TIMEOUT_MIN_MS, SCAN_TIMEOUT_MAX_MS);
  const totalBudgetMs = parseMs(
    env.VISION_TOTAL_BUDGET_MS,
    SCAN_TOTAL_BUDGET_MS,
    timeoutMs,
    SCAN_BUDGET_MAX_MS,
  );
  return { timeoutMs, totalBudgetMs };
}
