export type NotificationKind = 'like' | 'comment' | 'follow';

/** One line for the notifications list. */
export function notificationText(kind: NotificationKind, actorName: string): string {
  const name = actorName.trim() || 'A diner';
  if (kind === 'like') return `${name} liked your score`;
  if (kind === 'comment') return `${name} commented on your score`;
  return `${name} followed you`;
}
