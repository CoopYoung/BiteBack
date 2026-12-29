export const DEFAULT_FREE_DAILY_CAP = 10;
export const DEFAULT_PREMIUM_DAILY_CAP = 100;
export const DEFAULT_GLOBAL_DAILY_CAP = 2000;

export function parseCap(value: string | undefined, fallback: number): number {
  if (value == null || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

export function readQuotaCaps(env: Record<string, string | undefined>): {
  freeDailyCap: number;
  premiumDailyCap: number;
  globalDailyCap: number;
} {
  return {
    freeDailyCap: parseCap(env.VISION_FREE_DAILY_CAP, DEFAULT_FREE_DAILY_CAP),
    premiumDailyCap: parseCap(env.VISION_PREMIUM_DAILY_CAP, DEFAULT_PREMIUM_DAILY_CAP),
    globalDailyCap: parseCap(env.VISION_DAILY_GLOBAL_CAP, DEFAULT_GLOBAL_DAILY_CAP),
  };
}

export function capForTier(tier: 'free' | 'premium', caps: { freeDailyCap: number; premiumDailyCap: number }): number {
  return tier === 'premium' ? caps.premiumDailyCap : caps.freeDailyCap;
}

/** True when this scan is still allowed. used is the count before this scan. */
export function scanAllowedAtBoundary(used: number, cap: number): boolean {
  return used < cap;
}
