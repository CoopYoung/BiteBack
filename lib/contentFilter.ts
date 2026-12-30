/** Reject clearly objectionable user-generated text before it is stored. */

export const OBJECTIONABLE_TEXT_MESSAGE =
  'This text is not allowed. Remove offensive language and try again.';

const BLOCKED_PHRASES = [
  'kill yourself',
  'kill yourselves',
  'go kill yourself',
] as const;

const BLOCKED_WORDS = [
  'nigger',
  'nigga',
  'faggot',
  'rape',
  'rapist',
  'kike',
  'spic',
  'chink',
] as const;

function normalizeUserText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsObjectionableText(value: string): boolean {
  const normalized = normalizeUserText(value);
  if (!normalized) return false;
  if (BLOCKED_PHRASES.some((phrase) => normalized.includes(phrase))) return true;
  const tokens = new Set(normalized.split(' '));
  return BLOCKED_WORDS.some((word) => tokens.has(word));
}

export function assertAllowedUserText(value: string | null | undefined): void {
  if (typeof value !== 'string' || !value.trim()) return;
  if (containsObjectionableText(value)) {
    throw new Error(OBJECTIONABLE_TEXT_MESSAGE);
  }
}
