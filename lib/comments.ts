/** Community comments stay short enough to read in the feed. */
export const COMMENT_LIMIT = 280;

/** Trim a comment and cap it. An empty result is not saved. */
export function commentBody(value: string): string {
  return value.trim().slice(0, COMMENT_LIMIT);
}
