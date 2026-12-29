import { isNetworkError } from '@/lib/errorMessages';

export const RETRY_MAX_ATTEMPTS = 3;
export const RETRY_BASE_MS = 300;

export interface RetryOptions {
  maxAttempts?: number;
  baseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function statusOf(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as { status?: unknown; statusCode?: unknown };
  for (const value of [record.status, record.statusCode]) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d{3}$/.test(value)) return Number(value);
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown }).message === 'string'
        ? ((error as { message: string }).message)
        : '';
  const match = message.match(/\b(408|429|5\d\d)\b/);
  return match ? Number(match[1]) : null;
}

/**
 * Idempotent reads may retry network failures, timeouts, 408, 429, and 5xx.
 * Other 4xx responses are not retried.
 */
export function isRetryableError(error: unknown): boolean {
  if (isNetworkError(error)) return true;
  const status = statusOf(error);
  if (status === 408 || status === 429) return true;
  if (status !== null && status >= 500) return true;
  if (status !== null && status >= 400 && status < 500) return false;

  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : String(error ?? '');
  const lower = message.toLowerCase();
  if (lower.includes('timeout') || lower.includes('timed out')) return true;
  return false;
}

/** Delay before the next attempt: base * 2^attempt + jitter in [0, base). */
export function retryDelayMs(
  attemptIndex: number,
  baseMs: number = RETRY_BASE_MS,
  random: () => number = Math.random,
): number {
  const exponential = baseMs * 2 ** attemptIndex;
  const jitter = Math.floor(random() * baseMs);
  return exponential + jitter;
}

/**
 * Retry an idempotent read. Writes must not use this helper.
 * `attemptIndex` 0 is the first try; at most `maxAttempts` tries run.
 */
export async function retryRead<T>(load: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = options.maxAttempts ?? RETRY_MAX_ATTEMPTS;
  const baseMs = options.baseMs ?? RETRY_BASE_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      lastError = error;
      const isLast = attempt === maxAttempts - 1;
      if (isLast || !isRetryableError(error)) throw error;
      await sleep(retryDelayMs(attempt, baseMs, random));
    }
  }
  throw lastError;
}
