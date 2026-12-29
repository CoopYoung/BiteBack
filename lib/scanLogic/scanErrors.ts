export const SCAN_ERROR_CODES = [
  'unavailable',
  'limit',
  'busy',
  'provider',
  'timeout',
  'unreadable',
  'not_receipt',
  'offline',
  'unauthorized',
] as const;

export type ScanErrorCode = (typeof SCAN_ERROR_CODES)[number];

export type ScanTier = 'free' | 'premium';

export function isScanErrorCode(value: unknown): value is ScanErrorCode {
  return typeof value === 'string' && (SCAN_ERROR_CODES as readonly string[]).includes(value);
}

export function scanFallbackMessage(
  code: ScanErrorCode | null | undefined,
  tier?: ScanTier | null,
  dailyCap?: number | null,
): string {
  if (code === 'offline') {
    return "You're offline. Enter the details below. The photo can be read when you're back online.";
  }
  if (code === 'limit' && tier !== 'premium') {
    const cap = dailyCap != null && Number.isFinite(dailyCap) ? dailyCap : 10;
    return `You've used today's ${cap} free scans. Enter this one by hand, or go premium for more.`;
  }
  if (code === 'limit') {
    const cap = dailyCap != null && Number.isFinite(dailyCap) ? dailyCap : 100;
    return `You've used today's ${cap} scans. Enter this one by hand.`;
  }
  if (code === 'busy') {
    return "Receipt scanning is at today's limit. Enter the details below.";
  }
  if (code === 'not_receipt') {
    return "This photo isn't a receipt. Enter the details below.";
  }
  if (code === 'unreadable') {
    return 'This photo could not be read. Enter the details below.';
  }
  if (code === 'timeout') {
    return 'Reading this receipt took too long. Enter the details below.';
  }
  if (code === 'unauthorized') {
    return 'Sign in to scan a receipt. You can still enter the details below.';
  }
  if (code === 'provider') {
    return 'The receipt reader did not return a result. Enter the details below.';
  }
  return 'This receipt could not be read. Enter the details below.';
}
