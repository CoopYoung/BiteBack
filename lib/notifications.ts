import type { NotificationKind } from '@/types';

const MODERATION_KINDS: NotificationKind[] = [
  'content_hidden',
  'content_unhidden',
  'appeal_upheld',
  'appeal_restored',
];

export function isModerationNotice(kind: NotificationKind): boolean {
  return MODERATION_KINDS.includes(kind);
}

/** One line for the notifications list. */
export function notificationText(
  kind: NotificationKind,
  actorName: string,
  restaurantName?: string | null,
  body?: string | null,
): string {
  if (isModerationNotice(kind)) {
    const text = body?.trim();
    if (text) return text;
    if (kind === 'content_hidden') return 'Your content was hidden. You can appeal.';
    if (kind === 'content_unhidden') return 'Your content is visible again.';
    if (kind === 'appeal_restored') return 'Your appeal restored the hidden item.';
    return 'Your appeal was reviewed. The item stays hidden.';
  }
  const name = actorName.trim() || 'A diner';
  if (kind === 'like') return `${name} liked your score`;
  if (kind === 'comment') return `${name} commented on your score`;
  if (kind === 'go_verdict') {
    const place = restaurantName?.trim();
    return place ? `${name} said Go at ${place}` : `${name} said Go`;
  }
  return `${name} followed you`;
}
