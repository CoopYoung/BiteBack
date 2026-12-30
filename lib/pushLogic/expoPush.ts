export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPT_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const EXPO_PUSH_BATCH = 100;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string | null>;
  badge?: number;
  sound?: 'default';
}

export interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface ExpoPushReceipt {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

export interface PushJob {
  job_id: string;
  notification_id: string;
  user_id: string;
  kind: string;
  body: string;
  restaurant_name: string | null;
  city: string | null;
  item_name: string | null;
  post_id: string | null;
  actor_id: string | null;
  target_type: string | null;
  target_id: string | null;
  badge: number;
  tokens: string[];
}

export function expoPushHeaders(accessToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
  };
  const token = accessToken?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function pushDataForJob(job: PushJob): Record<string, string | null> {
  return {
    notificationId: job.notification_id,
    kind: job.kind,
    restaurantName: job.restaurant_name,
    city: job.city,
    itemName: job.item_name,
    postId: job.post_id,
    actorId: job.actor_id,
    targetType: job.target_type,
    targetId: job.target_id,
  };
}

export function messagesForJob(job: PushJob): ExpoPushMessage[] {
  const body = job.body.trim() || 'You have a new notification';
  return job.tokens.filter((token) => token.trim()).map((token) => ({
    to: token,
    title: 'BiteBack',
    body,
    data: pushDataForJob(job),
    badge: Math.max(0, job.badge || 0),
    sound: 'default' as const,
  }));
}

export function chunkMessages(messages: ExpoPushMessage[], size = EXPO_PUSH_BATCH): ExpoPushMessage[][] {
  const chunks: ExpoPushMessage[][] = [];
  for (let index = 0; index < messages.length; index += size) {
    chunks.push(messages.slice(index, index + size));
  }
  return chunks;
}

export function ticketsFromResponse(payload: unknown): ExpoPushTicket[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: unknown }).data;
  if (Array.isArray(data)) return data as ExpoPushTicket[];
  if (data && typeof data === 'object') return [data as ExpoPushTicket];
  return [];
}

export function receiptsFromResponse(payload: unknown): Record<string, ExpoPushReceipt> {
  if (!payload || typeof payload !== 'object') return {};
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  return data as Record<string, ExpoPushReceipt>;
}

export function deviceNotRegistered(ticketOrReceipt: { details?: { error?: string }; message?: string }): boolean {
  const code = ticketOrReceipt.details?.error ?? '';
  const message = ticketOrReceipt.message ?? '';
  return code === 'DeviceNotRegistered' || message.includes('DeviceNotRegistered');
}
