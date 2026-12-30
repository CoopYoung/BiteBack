import type { AppNotification, NotificationKind, NotificationPreferences } from '@/types';

export type { NotificationKind };

const MODERATION_KINDS: NotificationKind[] = [
  'content_hidden',
  'content_unhidden',
  'appeal_upheld',
  'appeal_restored',
];

export function isModerationNotice(kind: NotificationKind): boolean {
  return MODERATION_KINDS.includes(kind);
}

export const DEFAULT_NOTIFICATION_PREFERENCES: Omit<NotificationPreferences, 'user_id' | 'updated_at'> = {
  likes: true,
  comments: true,
  follows: true,
  go_verdicts: true,
  bitter_trends: true,
  budget_reminders: true,
  saved_changes: true,
  push_likes: false,
  push_comments: false,
  push_follows: false,
  push_go_verdicts: true,
  push_bitter_trends: false,
  push_budget_reminders: false,
  push_saved_changes: true,
  quiet_hours_enabled: true,
  quiet_hours_start: '22:00:00',
  quiet_hours_end: '08:00:00',
};

export const NOTIFICATION_UNAVAILABLE = 'This item is no longer available.';

export interface NotificationGroup {
  id: string;
  ids: string[];
  kind: NotificationKind;
  actor_id: string | null;
  actor_name: string;
  actor_count: number;
  post_id: string | null;
  receipt_id: string | null;
  restaurant_name: string | null;
  city: string | null;
  item_name: string | null;
  created_at: string;
  read_at: string | null;
  post_hidden: boolean;
  post_missing: boolean;
  body: string | null;
  target_type: AppNotification['target_type'];
  target_id: string | null;
}

export function defaultNotificationPreferences(userId: string): NotificationPreferences {
  return {
    user_id: userId,
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    updated_at: new Date(0).toISOString(),
  };
}

export function notificationKindEnabled(
  prefs: NotificationPreferences,
  kind: NotificationKind,
): boolean {
  if (isModerationNotice(kind) || kind === 'moderation' || kind === 'account_security') return true;
  if (kind === 'like') return prefs.likes;
  if (kind === 'comment') return prefs.comments;
  if (kind === 'follow') return prefs.follows;
  if (kind === 'go_verdict') return prefs.go_verdicts;
  if (kind === 'bitter_trend') return prefs.bitter_trends && prefs.saved_changes;
  if (kind === 'dish_trend' || kind === 'saved_price_change') return prefs.saved_changes;
  if (kind === 'budget_reminder') return prefs.budget_reminders;
  return false;
}

function actorLabel(name: string): string {
  return name.trim() || 'A diner';
}

function othersLabel(count: number): string {
  if (count <= 1) return '';
  if (count === 2) return ' and 1 other';
  return ` and ${count - 1} others`;
}

/** One line for the notifications list. */
export function notificationText(
  kind: NotificationKind,
  actorName: string,
  restaurantName?: string | null,
  actorCountOrBody?: number | string | null,
): string {
  if (isModerationNotice(kind)) {
    const text = typeof actorCountOrBody === 'string' ? actorCountOrBody.trim() : '';
    if (text) return text;
    if (kind === 'content_hidden') return 'Your content was hidden. You can appeal.';
    if (kind === 'content_unhidden') return 'Your content is visible again.';
    if (kind === 'appeal_restored') return 'Your appeal restored the hidden item.';
    return 'Your appeal was reviewed. The item stays hidden.';
  }
  const actorCount = typeof actorCountOrBody === 'number' ? actorCountOrBody : 1;
  const name = actorLabel(actorName);
  const others = othersLabel(actorCount);
  const who = `${name}${others}`;
  if (kind === 'like') return `${who} liked your score`;
  if (kind === 'comment') return `${who} commented on your score`;
  if (kind === 'go_verdict') {
    const place = restaurantName?.trim();
    return place ? `${who} said Go at ${place}` : `${who} said Go`;
  }
  if (kind === 'follow') return `${who} followed you`;
  if (kind === 'bitter_trend' || kind === 'dish_trend' || kind === 'saved_price_change') {
    const text = typeof actorCountOrBody === 'string' ? actorCountOrBody.trim() : '';
    if (text) return text;
    const place = restaurantName?.trim();
    if (kind === 'dish_trend') return place ? `Score changed for a saved dish at ${place}` : 'Score changed for a saved dish';
    if (kind === 'saved_price_change') return place ? `Typical price changed at ${place}` : 'Typical price changed for a saved item';
    return place ? `Score changed at ${place}` : 'Score changed at a saved restaurant';
  }
  if (kind === 'budget_reminder') return 'You may go over your monthly budget';
  if (kind === 'moderation') return 'A moderation update is ready';
  if (kind === 'account_security') return 'Account security notice';
  return `${who} followed you`;
}

function groupKey(note: AppNotification): string {
  if (note.kind === 'like' || note.kind === 'comment') {
    return `${note.kind}:${note.post_id ?? 'missing'}`;
  }
  if (note.kind === 'follow') return 'follow';
  if (note.kind === 'go_verdict') {
    const place = note.restaurant_name?.trim() || note.post_id || 'missing';
    return `go_verdict:${place}`;
  }
  return `${note.kind}:${note.id}`;
}

/** Collapse similar alerts already loaded for the list. */
export function groupNotifications(notes: AppNotification[]): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  const indexByKey = new Map<string, number>();

  for (const note of notes) {
    const key = groupKey(note);
    const existing = indexByKey.get(key);
    if (existing == null) {
      indexByKey.set(key, groups.length);
      groups.push({
        id: note.id,
        ids: [note.id],
        kind: note.kind,
        actor_id: note.actor_id,
        actor_name: note.actor_name,
        actor_count: 1,
        post_id: note.post_id,
        receipt_id: note.receipt_id ?? null,
        restaurant_name: note.restaurant_name ?? null,
        city: note.city ?? null,
        item_name: note.item_name ?? null,
        created_at: note.created_at,
        read_at: note.read_at,
        post_hidden: Boolean(note.post_hidden),
        post_missing: Boolean(note.post_missing),
        body: note.body ?? null,
        target_type: note.target_type ?? null,
        target_id: note.target_id ?? null,
      });
      continue;
    }
    const group = groups[existing];
    if (!group.ids.includes(note.id)) {
      group.ids.push(note.id);
      group.actor_count += 1;
    }
    if (note.read_at == null) group.read_at = null;
    if (note.post_hidden) group.post_hidden = true;
    if (note.post_missing) group.post_missing = true;
  }

  return groups;
}

export function notificationTargetUnavailable(group: NotificationGroup): boolean {
  if (isModerationNotice(group.kind)) return false;
  if (group.kind === 'follow') return !group.actor_id;
  if (group.kind === 'like' || group.kind === 'comment' || group.kind === 'go_verdict') {
    return group.post_missing || group.post_hidden || !group.post_id;
  }
  if (group.kind === 'bitter_trend' || group.kind === 'saved_price_change') {
    return !group.restaurant_name?.trim();
  }
  if (group.kind === 'dish_trend') {
    return !group.restaurant_name?.trim() || !group.item_name?.trim();
  }
  return false;
}
