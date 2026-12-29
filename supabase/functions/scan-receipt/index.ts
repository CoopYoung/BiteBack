import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, envMap, jsonResponse } from '../_shared/cors.ts';
import { scanFallbackMessage, type ScanErrorCode, type ScanTier } from '../../../lib/scanLogic/scanErrors.ts';
import {
  SCAN_MAX_IMAGE_BYTES,
  SCAN_TIMEOUT_MS,
  extractJsonObject,
  imageByteLength,
  isOwnedReceiptPath,
  validateVisionReceipt,
  type ValidatedScan,
} from '../../../lib/scanLogic/scanSchema.ts';
import { readQuotaCaps } from '../../../lib/scanLogic/quotaCaps.ts';
import { callVisionWithFallback, readVisionProviders } from '../../../lib/scanLogic/visionClient.ts';

interface ScanBody {
  imageBase64?: unknown;
  imagePath?: unknown;
  imageHash?: unknown;
  receiptId?: unknown;
  mimeType?: unknown;
  quotaOnly?: unknown;
  isPremium?: unknown;
  is_premium?: unknown;
}

interface QuotaRow {
  scans_used: number;
  scans_remaining: number;
  daily_cap: number;
  tier: ScanTier;
  global_remaining?: number;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function mimeFromPath(path: string, fallback: string): string {
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.webp')) return 'image/webp';
  if (fallback.startsWith('image/')) return fallback;
  return 'image/jpeg';
}

async function logFailure(
  userClient: ReturnType<typeof createClient>,
  code: ScanErrorCode,
): Promise<void> {
  try {
    await userClient.from('app_errors').insert({
      message: `scan-receipt:${code}`,
      screen: 'scan-receipt',
      platform: 'edge',
    });
  } catch {
    // Logging must not change the client fallback.
  }
}

function fail(
  code: ScanErrorCode,
  tier: ScanTier | null,
  quota: QuotaRow | null,
  status = 200,
): Response {
  return jsonResponse(
    {
      ok: false,
      error: code,
      message: scanFallbackMessage(code, tier, quota?.daily_cap),
      receipt: null,
      quota,
    },
    status,
  );
}

function toClientReceipt(receipt: ValidatedScan) {
  return {
    restaurantName: receipt.restaurantName,
    city: receipt.city,
    date: receipt.date,
    items: receipt.items.map((item) => ({
      name: item.name,
      price: item.unitPrice,
      quantity: item.quantity,
      calories: null,
    })),
    subtotal: receipt.subtotal,
    tax: receipt.tax,
    tip: receipt.tip,
    total: receipt.total,
    rawText: '',
    currency: receipt.currency,
    address: receipt.address,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'unavailable' }, 405);
  }

  const env = envMap();
  const supabaseUrl = env.SUPABASE_URL ?? '';
  const anonKey = env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader.startsWith('Bearer ')) {
    return fail('unauthorized', null, null, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const service = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const userId = userData.user?.id;
  if (userError || !userId) {
    return fail('unauthorized', null, null, 401);
  }

  let body: ScanBody = {};
  try {
    body = (await req.json()) as ScanBody;
  } catch {
    body = {};
  }
  // Client-supplied premium flags are ignored. Tier comes from the database.
  void body.isPremium;
  void body.is_premium;

  const caps = readQuotaCaps(env);
  await service.rpc('sync_scan_quota_settings', {
    p_free_daily_cap: caps.freeDailyCap,
    p_premium_daily_cap: caps.premiumDailyCap,
    p_global_daily_cap: caps.globalDailyCap,
  });

  const quotaResult = await userClient.rpc('get_my_scan_quota');
  const quota = ((quotaResult.data as QuotaRow[] | null) ?? [])[0] ?? null;
  const tier: ScanTier = quota?.tier === 'premium' ? 'premium' : 'free';

  if (body.quotaOnly === true) {
    return jsonResponse({ ok: true, quota, receipt: null });
  }

  const imageHash = asString(body.imageHash).toLowerCase();
  if (imageHash) {
    const cached = await service
      .from('receipt_scan_cache')
      .select('result')
      .eq('user_id', userId)
      .eq('image_hash', imageHash)
      .maybeSingle();
    if (cached.data?.result) {
      // Cache rows are keyed by this user. Another diner's hash is not reused.
      try {
        await service.rpc('record_receipt_scan_cache_hit');
      } catch {
        // Metrics must not prevent a cached receipt from being returned.
      }
      await service.rpc('record_receipt_scan_success', {
        p_user_id: userId,
        p_image_hash: imageHash,
      });
      const receiptId = asString(body.receiptId);
      if (receiptId) {
        await service.rpc('mark_receipt_score_backed', {
          p_receipt_id: receiptId,
          p_user_id: userId,
        });
      }
      return jsonResponse({
        ok: true,
        cached: true,
        receipt: cached.data.result,
        quota,
        error: null,
        message: null,
      });
    }
  }

  const providers = readVisionProviders(env);
  if (!providers.primary) {
    await logFailure(userClient, 'unavailable');
    return fail('unavailable', tier, quota);
  }

  let imageBase64 = asString(body.imageBase64);
  let mimeType = asString(body.mimeType) || 'image/jpeg';
  const imagePath = asString(body.imagePath);

  if (!imageBase64 && imagePath) {
    if (!isOwnedReceiptPath(imagePath, userId)) {
      await logFailure(userClient, 'unreadable');
      return fail('unreadable', tier, quota);
    }
    const downloaded = await userClient.storage.from('receipt-images').download(imagePath);
    if (downloaded.error || !downloaded.data) {
      await logFailure(userClient, 'unreadable');
      return fail('unreadable', tier, quota);
    }
    const buffer = new Uint8Array(await downloaded.data.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > SCAN_MAX_IMAGE_BYTES) {
      await logFailure(userClient, 'unreadable');
      return fail('unreadable', tier, quota);
    }
    imageBase64 = bytesToBase64(buffer);
    mimeType = mimeFromPath(imagePath, downloaded.data.type || mimeType);
  }

  if (!imageBase64) {
    await logFailure(userClient, 'unreadable');
    return fail('unreadable', tier, quota);
  }
  if (imageByteLength(imageBase64) > SCAN_MAX_IMAGE_BYTES) {
    await logFailure(userClient, 'unreadable');
    return fail('unreadable', tier, quota);
  }

  const consumed = await service.rpc('consume_receipt_scan', { p_user_id: userId });
  const consumeRow = ((consumed.data as Array<QuotaRow & { allowed: boolean; reason: string }> | null) ?? [])[0];
  if (consumed.error || !consumeRow) {
    await logFailure(userClient, 'unavailable');
    return fail('unavailable', tier, quota);
  }
  const nextQuota: QuotaRow = {
    scans_used: consumeRow.scans_used,
    scans_remaining: consumeRow.scans_remaining,
    daily_cap: consumeRow.daily_cap,
    tier: consumeRow.tier === 'premium' ? 'premium' : 'free',
  };
  if (!consumeRow.allowed) {
    const code: ScanErrorCode = consumeRow.reason === 'busy' ? 'busy' : 'limit';
    await logFailure(userClient, code);
    return fail(code, nextQuota.tier, nextQuota);
  }

  const vision = await callVisionWithFallback(providers, imageBase64, mimeType, {
    timeoutMs: SCAN_TIMEOUT_MS,
  });
  if (!vision.ok) {
    const code: ScanErrorCode = vision.reason === 'timeout' ? 'timeout' : vision.reason === 'unavailable' ? 'unavailable' : 'provider';
    const refunded = await service.rpc('refund_receipt_scan', { p_user_id: userId });
    const refundRow = ((refunded.data as QuotaRow[] | null) ?? [])[0];
    await logFailure(userClient, code);
    return fail(code, nextQuota.tier, refundRow ?? nextQuota);
  }

  const parsed = validateVisionReceipt(extractJsonObject(vision.text));
  if (!parsed.ok) {
    await logFailure(userClient, parsed.reason);
    return fail(parsed.reason, nextQuota.tier, nextQuota);
  }

  const receipt = toClientReceipt(parsed.receipt);
  if (imageHash) {
    await service.from('receipt_scan_cache').upsert({
      user_id: userId,
      image_hash: imageHash,
      result: receipt,
    });
    await service.rpc('record_receipt_scan_success', {
      p_user_id: userId,
      p_image_hash: imageHash,
    });
  }

  const receiptId = asString(body.receiptId);
  if (receiptId) {
    await service.rpc('mark_receipt_score_backed', {
      p_receipt_id: receiptId,
      p_user_id: userId,
    });
  }

  return jsonResponse({
    ok: true,
    cached: false,
    receipt,
    quota: nextQuota,
    error: null,
    message: null,
  });
});
