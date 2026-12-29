export const SCORE_RATING_DAILY_CAP = 30;
export const SCORE_RATING_WEEKLY_RESTAURANT_CAP = 8;
export const SCORE_REVIEW_DAILY_CAP = 10;
export const SCORE_REVIEW_WEEKLY_RESTAURANT_CAP = 2;
export const SCORE_VERDICT_DAILY_CAP = 20;
export const SCORE_VERDICT_WEEKLY_RESTAURANT_CAP = 3;

export const DAILY_RATING_LIMIT_MESSAGE =
  "You've reached today's rating limit. Try again tomorrow.";
export const WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE =
  "You've rated this restaurant enough this week.";
export const DAILY_REVIEW_LIMIT_MESSAGE =
  "You've reached today's review limit. Try again tomorrow.";
export const WEEKLY_RESTAURANT_REVIEW_LIMIT_MESSAGE =
  "You've reviewed this restaurant enough this week.";
export const DAILY_VERDICT_LIMIT_MESSAGE =
  "You've reached today's Go/Avoid limit. Try again tomorrow.";
export const WEEKLY_RESTAURANT_VERDICT_LIMIT_MESSAGE =
  "You've posted enough Go/Avoid verdicts for this restaurant this week.";

const SCORE_LIMIT_SNIPPETS = [
  "today's rating limit",
  'rated this restaurant enough this week',
  "today's review limit",
  'reviewed this restaurant enough this week',
  "today's Go/Avoid limit",
  'Go/Avoid verdicts for this restaurant this week',
] as const;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error ?? '');
}

/** True when the database rejected a rating, review, or verdict for a daily or weekly score cap. */
export function isScoreLimitError(error: unknown): boolean {
  const text = errorText(error);
  return SCORE_LIMIT_SNIPPETS.some((snippet) => text.includes(snippet));
}

/** Diner-facing copy for a score-limit rejection, or null when the error is something else. */
export function scoreLimitMessage(error: unknown): string | null {
  const text = errorText(error);
  if (text.includes("today's rating limit")) return DAILY_RATING_LIMIT_MESSAGE;
  if (text.includes('rated this restaurant enough this week')) {
    return WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE;
  }
  if (text.includes("today's review limit")) return DAILY_REVIEW_LIMIT_MESSAGE;
  if (text.includes('reviewed this restaurant enough this week')) {
    return WEEKLY_RESTAURANT_REVIEW_LIMIT_MESSAGE;
  }
  if (text.includes("today's Go/Avoid limit")) return DAILY_VERDICT_LIMIT_MESSAGE;
  if (text.includes('Go/Avoid verdicts for this restaurant this week')) {
    return WEEKLY_RESTAURANT_VERDICT_LIMIT_MESSAGE;
  }
  return null;
}
