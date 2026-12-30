import { drainPushQueue } from '@/lib/pushLogic/drainPushQueue';
import { messagesForJob, type PushJob } from '@/lib/pushLogic/expoPush';

const job: PushJob = {
  job_id: 'job-1',
  notification_id: 'note-1',
  user_id: 'user-1',
  kind: 'go_verdict',
  body: 'Sam said Go at Taco Stand',
  restaurant_name: 'Taco Stand',
  city: 'Austin',
  item_name: null,
  post_id: 'post-1',
  actor_id: 'user-2',
  target_type: null,
  target_id: null,
  badge: 2,
  tokens: ['ExponentPushToken[abc]'],
};

describe('drainPushQueue', () => {
  it('sends a claimed job through the mocked Expo API and marks it sent', async () => {
    const rpc = jest.fn(async (fn: string) => {
      if (fn === 'claim_push_jobs') return { data: [job], error: null };
      if (fn === 'push_job_should_send') return { data: 'send', error: null };
      return { data: null, error: null };
    });
    const fetchImpl = jest.fn(async (url: string) => {
      if (String(url).includes('getReceipts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { 'ticket-1': { status: 'ok' } } }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ status: 'ok', id: 'ticket-1' }] }),
      } as Response;
    });

    const result = await drainPushQueue({
      client: { rpc },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sendUrl: 'https://expo.test/send',
      receiptUrl: 'https://expo.test/getReceipts',
    });

    expect(result.sent).toBe(1);
    expect(rpc).toHaveBeenCalledWith('complete_push_job', expect.objectContaining({ p_status: 'sent' }));
    const firstCall = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const sentBody = JSON.parse(String(firstCall[1].body));
    expect(sentBody[0].body).toBe('Sam said Go at Taco Stand');
    expect(sentBody[0].data.notificationId).toBe('note-1');
    expect(JSON.stringify(sentBody)).not.toMatch(/bio|email|dietary/i);
  });

  it('disables a token when Expo reports DeviceNotRegistered', async () => {
    const rpc = jest.fn(async (fn: string) => {
      if (fn === 'claim_push_jobs') return { data: [job], error: null };
      if (fn === 'push_job_should_send') return { data: 'send', error: null };
      return { data: null, error: null };
    });
    const fetchImpl = jest.fn(async (url: string) => {
      if (String(url).includes('getReceipts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { 'ticket-1': { status: 'error', details: { error: 'DeviceNotRegistered' } } },
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ status: 'ok', id: 'ticket-1' }] }),
      } as Response;
    });

    const result = await drainPushQueue({
      client: { rpc },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.disabledTokens).toBe(1);
    expect(rpc).toHaveBeenCalledWith('disable_push_token', { p_token: 'ExponentPushToken[abc]' });
  });

  it('skips quiet hours, opted-out jobs, and retries a 500', async () => {
    const rpc = jest.fn(async (fn: string) => {
      if (fn === 'claim_push_jobs') {
        return {
          data: [
            { ...job, job_id: 'quiet' },
            { ...job, job_id: 'opt' },
            { ...job, job_id: 'retry' },
          ],
          error: null,
        };
      }
      if (fn === 'push_job_should_send') {
        const id = (rpc.mock.calls.filter((call) => call[0] === 'push_job_should_send').length);
        if (id === 1) return { data: 'quiet_hours', error: null };
        if (id === 2) return { data: 'opted_out', error: null };
        return { data: 'send', error: null };
      }
      return { data: null, error: null };
    });
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response);
    const result = await drainPushQueue({
      client: { rpc },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.skipped).toBe(2);
    expect(result.retried).toBe(1);
    expect(rpc).toHaveBeenCalledWith('defer_push_job_for_quiet_hours', { p_job_id: 'quiet' });
  });

  it('builds a payload without private profile fields', () => {
    const [message] = messagesForJob(job);
    expect(message.title).toBe('BiteBack');
    expect(message.data).toEqual(
      expect.objectContaining({ notificationId: 'note-1', restaurantName: 'Taco Stand' }),
    );
    expect(Object.keys(message.data)).not.toContain('email');
  });
});
