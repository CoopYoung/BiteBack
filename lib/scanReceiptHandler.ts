/**
 * scan-receipt request handler. The Edge Function wires real Supabase and
 * env. Unit tests pass mocks. Never returns provider errors or secrets.
 */

import {
  SCAN_IMAGE_MAX_BYTES,
  SCAN_TIMEOUT_MS,
  VISION_SYSTEM_PROMPT,
  clientSafeScanError,
  decodeBase64ByteLength,
  emptyParsedReceipt,
  extractJsonObject,
  mapVisionReceipt,
  mimeFromPath,
  readVisionMessageContent,
  validateVisionReceipt,
  visionChatCompletionsUrl,
  visionUserPrompt,
  type ParsedReceipt,
} from './scanVision';
import { isReceiptImagePath } from './receiptImage';

export interface ScanReceiptDeps {
  getEnv: (name: string) => string | undefined;
  fetch: typeof fetch;
  getUser: (authHeader: string | null) => Promise<{ id: string } | null>;
  downloadOwnedImage: (
    userId: string,
    path: string,
  ) => Promise<{ base64: string; mimeType: string } | null>;
  consumeQuota: (userId: string) => Promise<void>;
  logFailure: (userId: string | null, message: string) => Promise<void>;
}

interface ScanRequestBody {
  imagePath?: unknown;
  imageBase64?: unknown;
  mimeType?: unknown;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders())) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function stripDataUrl(value: string): { base64: string; mimeType: string | null } {
  const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return { base64: value.replace(/\s/g, ''), mimeType: null };
  return { base64: match[2].replace(/\s/g, ''), mimeType: match[1] };
}

function allowedMime(value: string): string | null {
  const mime = value.trim().toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'image/jpeg';
  if (mime === 'image/png' || mime === 'image/webp') return mime;
  return null;
}

async function readImage(
  body: ScanRequestBody,
  userId: string,
  deps: ScanReceiptDeps,
): Promise<{ base64: string; mimeType: string }> {
  const path = typeof body.imagePath === 'string' ? body.imagePath.trim() : '';
  if (path) {
    if (!isReceiptImagePath(path) || !path.startsWith(`${userId}/`)) {
      throw Object.assign(new Error('forbidden_path'), { code: 'failed' });
    }
    const downloaded = await deps.downloadOwnedImage(userId, path);
    if (!downloaded) throw Object.assign(new Error('missing_image'), { code: 'failed' });
    return downloaded;
  }

  if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
    throw Object.assign(new Error('missing_image'), { code: 'failed' });
  }
  const stripped = stripDataUrl(body.imageBase64.trim());
  const mime =
    allowedMime(typeof body.mimeType === 'string' ? body.mimeType : '') ??
    allowedMime(stripped.mimeType ?? '') ??
    'image/jpeg';
  return { base64: stripped.base64, mimeType: mime };
}

async function callVisionModel(
  deps: ScanReceiptDeps,
  image: { base64: string; mimeType: string },
): Promise<ParsedReceipt> {
  const apiKey = deps.getEnv('VISION_API_KEY')?.trim() ?? '';
  const model = deps.getEnv('VISION_MODEL')?.trim() ?? '';
  const baseUrl = deps.getEnv('VISION_API_BASE_URL')?.trim() || 'https://api.x.ai/v1';
  if (!apiKey || !model) {
    throw Object.assign(new Error('unconfigured'), { code: 'unconfigured' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
  try {
    const response = await deps.fetch(visionChatCompletionsUrl(baseUrl), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: VISION_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: visionUserPrompt() },
              {
                type: 'image_url',
                image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw Object.assign(new Error('provider_failed'), { code: 'failed' });
    }
    const payload: unknown = await response.json();
    const text = readVisionMessageContent(payload);
    const parsed = validateVisionReceipt(extractJsonObject(text));
    return mapVisionReceipt(parsed);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw Object.assign(new Error('timeout'), { code: 'timeout' });
    }
    if (error instanceof Error && error.message === 'not_receipt') {
      throw Object.assign(new Error('not_receipt'), { code: 'not_receipt' });
    }
    if (error && typeof error === 'object' && 'code' in error) throw error;
    throw Object.assign(new Error('failed'), { code: 'failed' });
  } finally {
    clearTimeout(timer);
  }
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
  }
  if (error instanceof Error && /too many scans/i.test(error.message)) return 'rate_limited';
  return 'failed';
}

export async function handleScanReceiptRequest(
  req: Request,
  deps: ScanReceiptDeps,
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return withCors(new Response('ok', { status: 200 }));
  }
  if (req.method !== 'POST') {
    return withCors(jsonResponse({ error: 'failed', message: 'Use POST.' }, 405));
  }

  let userId: string | null = null;
  try {
    const user = await deps.getUser(req.headers.get('Authorization'));
    if (!user?.id) {
      const safe = clientSafeScanError('unauthorized');
      return withCors(jsonResponse({ error: safe.error, message: safe.message }, safe.status));
    }
    userId = user.id;

    const apiKey = deps.getEnv('VISION_API_KEY')?.trim() ?? '';
    const model = deps.getEnv('VISION_MODEL')?.trim() ?? '';
    if (!apiKey || !model) {
      const safe = clientSafeScanError('unconfigured');
      return withCors(jsonResponse({ error: safe.error, message: safe.message }, safe.status));
    }

    let body: ScanRequestBody = {};
    try {
      body = (await req.json()) as ScanRequestBody;
    } catch {
      body = {};
    }

    const image = await readImage(body, user.id, deps);
    if (decodeBase64ByteLength(image.base64) > SCAN_IMAGE_MAX_BYTES) {
      const safe = clientSafeScanError('too_large');
      return withCors(jsonResponse({ error: safe.error, message: safe.message }, safe.status));
    }

    await deps.consumeQuota(user.id);
    const receipt = await callVisionModel(deps, image);
    return withCors(jsonResponse(receipt, 200));
  } catch (error) {
    const code = errorCode(error);
    const safe = clientSafeScanError(code);
    try {
      await deps.logFailure(userId, `scan-receipt ${safe.error}`);
    } catch {
      // Logging must not leak provider details or fail the response.
    }
    return withCors(
      jsonResponse(
        {
          ...emptyParsedReceipt(
            code === 'unconfigured' ||
              code === 'rate_limited' ||
              code === 'not_receipt' ||
              code === 'failed'
              ? code
              : 'failed',
            safe.message,
          ),
          error: safe.error,
          message: safe.message,
        },
        safe.status,
      ),
    );
  }
}

export function mimeFromOwnedPath(path: string): string {
  return mimeFromPath(path);
}
