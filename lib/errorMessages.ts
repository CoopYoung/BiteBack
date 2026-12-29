const NETWORK_MESSAGE = 'You appear to be offline. Check your connection and try again.';
const TIMEOUT_MESSAGE = 'The request timed out. Try again.';
const RATE_LIMIT_MESSAGE = 'Too many requests. Try again later.';
const AUTH_MESSAGE = 'Please sign in again.';
const PERMISSION_MESSAGE = 'You do not have permission to do that.';
const NOT_FOUND_MESSAGE = 'That item could not be found.';
const SERVER_MESSAGE = 'The server could not complete that request. Try again.';
const GENERIC_MESSAGE = 'That request failed. Check your connection and try again.';

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error ?? '');
}

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  for (const value of [record.status, record.statusCode]) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d{3}$/.test(value)) return Number(value);
  }
  return null;
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== 'object' || !('code' in error)) return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

/** True when the failure looks like a dropped or blocked network, not an HTTP response. */
export function isNetworkError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  if (!text) return false;
  return (
    text === 'failed to fetch' ||
    text.includes('typeerror: failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('networkerror') ||
    text.includes('network error') ||
    text.includes('load failed') ||
    text.includes('econnrefused') ||
    text.includes('econnreset') ||
    text.includes('enotfound') ||
    text.includes('etimedout') ||
    text.includes('socket hang up') ||
    text.includes('the internet connection appears to be offline') ||
    text.includes('err_internet_disconnected') ||
    text.includes('err_network_changed') ||
    text.includes('err_connection')
  );
}

/**
 * Map a raw Supabase, PostgREST, or network error to a short sentence
 * a diner can act on. Screens should show this instead of the raw object.
 */
export function toUserMessage(error: unknown, fallback: string = GENERIC_MESSAGE): string {
  const status = errorStatus(error);
  const code = errorCode(error);
  const text = errorText(error);
  const lower = text.toLowerCase();

  if (isNetworkError(error)) return NETWORK_MESSAGE;
  if (status === 408 || lower.includes('timeout') || lower.includes('timed out')) {
    return TIMEOUT_MESSAGE;
  }
  if (status === 429 || lower.includes('too many writes') || lower.includes('too many requests')) {
    return RATE_LIMIT_MESSAGE;
  }
  if (
    lower.includes("today's rating limit") ||
    lower.includes('rated this restaurant enough this week') ||
    lower.includes("today's review limit") ||
    lower.includes('reviewed this restaurant enough this week') ||
    lower.includes("today's go/avoid limit") ||
    lower.includes('go/avoid verdicts for this restaurant this week')
  ) {
    return text.replace(/^Failed to save (rating|review|verdict): /, '');
  }
  if (status === 401 || code === 'PGRST301' || lower.includes('jwt')) return AUTH_MESSAGE;
  if (status === 403 || code === '42501' || lower.includes('row-level security')) {
    return PERMISSION_MESSAGE;
  }
  if (status === 404 || code === 'PGRST116') return NOT_FOUND_MESSAGE;
  if (status !== null && status >= 500) return SERVER_MESSAGE;
  if (lower.includes('too many error reports')) return RATE_LIMIT_MESSAGE;
  if (text.trim().length > 0 && text.length <= 140 && !lower.includes('pgrst') && !/^[0-9a-z]{5}$/i.test(code)) {
    // Keep already-plain API prefixes such as "Failed to fetch receipts".
    if (/^failed to /i.test(text) || /^could not /i.test(text)) return text;
  }
  return fallback;
}
