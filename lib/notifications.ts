export type NotificationKind = 'like' | 'comment' | 'follow' | 'go_verdict';

/** One line for the notifications list. */
export function notificationText(
  kind: NotificationKind,
  actorName: string,
  restaurantName?: string | null,
): string {
  const name = actorName.trim() || 'A diner';
  if (kind === 'like') return `${name} liked your score`;
  if (kind === 'comment') return `${name} commented on your score`;
  if (kind === 'go_verdict') {
    const place = restaurantName?.trim();
    return place ? `${name} said Go at ${place}` : `${name} said Go`;
  }
  return `${name} followed you`;
}
