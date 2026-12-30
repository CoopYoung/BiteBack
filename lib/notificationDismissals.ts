import AsyncStorage from '@react-native-async-storage/async-storage';

export function dismissedNotificationsKey(userId: string): string {
  return `biteback.dismissed-notifications.${userId}`;
}

function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

/** Dismissed notification ids stay hidden after the screen remounts. */
export async function readDismissedNotificationIds(userId: string): Promise<string[]> {
  try {
    return parseIds(await AsyncStorage.getItem(dismissedNotificationsKey(userId)));
  } catch {
    return [];
  }
}

export async function writeDismissedNotificationIds(userId: string, ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(dismissedNotificationsKey(userId), JSON.stringify(ids));
  } catch {
    // The in-memory list still hides the row for this visit.
  }
}
