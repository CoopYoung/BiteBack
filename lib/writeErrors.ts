export const RATE_LIMIT_MESSAGE = 'Too many writes. Try again later.';

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

/** True when the database rejected a post, comment, like, or follow for rate limiting. */
export function isRateLimitError(error: unknown): boolean {
  return errorText(error).includes('Too many writes');
}

/** User-facing copy for a failed write. Rate-limit errors keep the server message. */
export function writeFailureMessage(error: unknown, fallback: string): string {
  return isRateLimitError(error) ? RATE_LIMIT_MESSAGE : fallback;
}
