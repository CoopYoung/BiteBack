import {
  chunkMessages,
  deviceNotRegistered,
  expoPushHeaders,
  EXPO_PUSH_RECEIPT_URL,
  EXPO_PUSH_SEND_URL,
  messagesForJob,
  receiptsFromResponse,
  ticketsFromResponse,
  type PushJob,
} from './expoPush';

export interface PushDrainClient {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
}

export interface DrainPushOptions {
  client: PushDrainClient;
  fetchImpl?: typeof fetch;
  accessToken?: string | null;
  sendUrl?: string;
  receiptUrl?: string;
  limit?: number;
}

export interface DrainPushResult {
  claimed: number;
  sent: number;
  skipped: number;
  retried: number;
  disabledTokens: number;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function asJobs(data: unknown): PushJob[] {
  if (!Array.isArray(data)) return [];
  return data.map((row) => {
    const item = row as Partial<PushJob>;
    return {
      job_id: String(item.job_id ?? ''),
      notification_id: String(item.notification_id ?? ''),
      user_id: String(item.user_id ?? ''),
      kind: String(item.kind ?? ''),
      body: String(item.body ?? ''),
      restaurant_name: item.restaurant_name ?? null,
      city: item.city ?? null,
      item_name: item.item_name ?? null,
      post_id: item.post_id ?? null,
      actor_id: item.actor_id ?? null,
      target_type: item.target_type ?? null,
      target_id: item.target_id ?? null,
      badge: typeof item.badge === 'number' ? item.badge : Number(item.badge) || 0,
      tokens: Array.isArray(item.tokens) ? item.tokens.filter((token) => typeof token === 'string') : [],
    };
  }).filter((job) => job.job_id);
}

export async function drainPushQueue(options: DrainPushOptions): Promise<DrainPushResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sendUrl = options.sendUrl ?? EXPO_PUSH_SEND_URL;
  const receiptUrl = options.receiptUrl ?? EXPO_PUSH_RECEIPT_URL;
  const headers = expoPushHeaders(options.accessToken);
  const result: DrainPushResult = {
    claimed: 0,
    sent: 0,
    skipped: 0,
    retried: 0,
    disabledTokens: 0,
  };

  const claimed = await options.client.rpc('claim_push_jobs', { p_limit: options.limit ?? 50 });
  if (claimed.error) throw new Error(claimed.error.message);
  const jobs = asJobs(claimed.data);
  result.claimed = jobs.length;

  for (const job of jobs) {
    const decision = await options.client.rpc('push_job_should_send', { p_job_id: job.job_id });
    if (decision.error) {
      await options.client.rpc('complete_push_job', {
        p_job_id: job.job_id,
        p_status: 'retry',
        p_error: decision.error.message,
      });
      result.retried += 1;
      continue;
    }
    const reason = typeof decision.data === 'string' ? decision.data : 'send';
    if (reason === 'already_sent') {
      result.skipped += 1;
      continue;
    }
    if (reason === 'quiet_hours') {
      await options.client.rpc('defer_push_job_for_quiet_hours', { p_job_id: job.job_id });
      result.skipped += 1;
      continue;
    }
    if (reason !== 'send') {
      await options.client.rpc('complete_push_job', {
        p_job_id: job.job_id,
        p_status: 'skipped',
        p_error: reason,
      });
      result.skipped += 1;
      continue;
    }

    const messages = messagesForJob(job);
    if (messages.length === 0) {
      await options.client.rpc('complete_push_job', {
        p_job_id: job.job_id,
        p_status: 'skipped',
        p_error: 'no_token',
      });
      result.skipped += 1;
      continue;
    }

    try {
      const ticketIds: string[] = [];
      const tokenByTicket = new Map<string, string>();
      let retryable = false;
      let lastError = '';

      for (const chunk of chunkMessages(messages)) {
        const response = await fetchImpl(sendUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(chunk),
        });
        if (response.status === 429 || response.status >= 500) {
          retryable = true;
          lastError = `expo ${response.status}`;
          break;
        }
        if (!response.ok) {
          lastError = `expo ${response.status}`;
          retryable = true;
          break;
        }
        const tickets = ticketsFromResponse(await readJson(response));
        tickets.forEach((ticket, index) => {
          const token = chunk[index]?.to;
          if (ticket.status === 'ok' && ticket.id) {
            ticketIds.push(ticket.id);
            if (token) tokenByTicket.set(ticket.id, token);
            return;
          }
          if (deviceNotRegistered(ticket) && token) {
            void options.client.rpc('disable_push_token', { p_token: token });
            result.disabledTokens += 1;
            return;
          }
          if (ticket.status === 'error') {
            lastError = ticket.message ?? ticket.details?.error ?? 'ticket error';
            retryable = true;
          }
        });
      }

      if (ticketIds.length > 0) {
        const receiptResponse = await fetchImpl(receiptUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ids: ticketIds }),
        });
        if (receiptResponse.ok) {
          const receipts = receiptsFromResponse(await readJson(receiptResponse));
          for (const [ticketId, receipt] of Object.entries(receipts)) {
            if (receipt.status === 'error' && deviceNotRegistered(receipt)) {
              const token = tokenByTicket.get(ticketId);
              if (token) {
                await options.client.rpc('disable_push_token', { p_token: token });
                result.disabledTokens += 1;
              }
            }
          }
        }
      }

      if (retryable && ticketIds.length === 0) {
        await options.client.rpc('complete_push_job', {
          p_job_id: job.job_id,
          p_status: 'retry',
          p_ticket_ids: ticketIds,
          p_error: lastError || 'expo send failed',
        });
        result.retried += 1;
        continue;
      }

      await options.client.rpc('complete_push_job', {
        p_job_id: job.job_id,
        p_status: 'sent',
        p_ticket_ids: ticketIds,
      });
      result.sent += 1;
    } catch (error) {
      await options.client.rpc('complete_push_job', {
        p_job_id: job.job_id,
        p_status: 'retry',
        p_error: error instanceof Error ? error.message : String(error),
      });
      result.retried += 1;
    }
  }

  return result;
}
