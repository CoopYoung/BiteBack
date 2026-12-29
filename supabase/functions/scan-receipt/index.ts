import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { handleScanReceiptRequest } from '../../../lib/scanReceiptHandler.ts';
import { mimeFromPath } from '../../../lib/scanVision.ts';

function env(name: string): string | undefined {
  return Deno.env.get(name) ?? undefined;
}

function clients(authHeader: string | null) {
  const url = env('SUPABASE_URL') ?? '';
  const anon = env('SUPABASE_ANON_KEY') ?? '';
  const service = env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const userClient = createClient(url, anon, {
    global: { headers: authHeader ? { Authorization: authHeader } : {} },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userClient, admin };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

Deno.serve((req) =>
  handleScanReceiptRequest(req, {
    getEnv: env,
    fetch,
    getUser: async (authHeader) => {
      if (!authHeader) return null;
      const { userClient } = clients(authHeader);
      const { data, error } = await userClient.auth.getUser();
      if (error || !data.user?.id) return null;
      return { id: data.user.id };
    },
    downloadOwnedImage: async (userId, path) => {
      if (!path.startsWith(`${userId}/`)) return null;
      const { admin } = clients(null);
      const { data, error } = await admin.storage.from('receipt-images').download(path);
      if (error || !data) return null;
      const buffer = new Uint8Array(await data.arrayBuffer());
      return { base64: bytesToBase64(buffer), mimeType: mimeFromPath(path) };
    },
    consumeQuota: async (userId) => {
      const { admin } = clients(null);
      const { error } = await admin.rpc('consume_scan_quota', { p_user_id: userId });
      if (error) {
        const message = error.message || '';
        if (/too many scans/i.test(message)) {
          throw Object.assign(new Error('rate_limited'), { code: 'rate_limited' });
        }
        throw Object.assign(new Error('failed'), { code: 'failed' });
      }
    },
    logFailure: async (userId, message) => {
      const { admin } = clients(null);
      await admin.from('app_errors').insert({
        user_id: userId,
        message: message.slice(0, 500),
        screen: 'scan-receipt',
        platform: 'edge',
      });
    },
  }),
);
