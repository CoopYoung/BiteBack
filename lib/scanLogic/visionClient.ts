export interface VisionProvider {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface VisionCallResult {
  ok: true;
  text: string;
  provider: 'primary' | 'fallback';
}

export interface VisionCallFailure {
  ok: false;
  reason: 'timeout' | 'provider' | 'unavailable';
  status?: number;
}

export type VisionOutcome = VisionCallResult | VisionCallFailure;

export interface VisionClientOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  retries?: number;
}

const DEFAULT_BASE_URL = 'https://api.x.ai/v1';

export function readVisionProviders(env: Record<string, string | undefined>): {
  primary: VisionProvider | null;
  fallback: VisionProvider | null;
} {
  const apiKey = env.VISION_API_KEY?.trim() ?? '';
  const model = env.VISION_MODEL?.trim() ?? '';
  const baseUrl = (env.VISION_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, '');
  const primary = apiKey && model ? { apiKey, model, baseUrl } : null;

  const fallbackKey = env.VISION_FALLBACK_API_KEY?.trim() ?? '';
  const fallbackModel = env.VISION_FALLBACK_MODEL?.trim() ?? '';
  const fallbackBase = env.VISION_FALLBACK_BASE_URL?.trim().replace(/\/$/, '') ?? '';
  const fallback =
    fallbackKey && fallbackModel && fallbackBase
      ? { apiKey: fallbackKey, model: fallbackModel, baseUrl: fallbackBase }
      : null;

  return { primary, fallback };
}

export function visionPrompt(): string {
  return [
    'Read this restaurant receipt photo.',
    'Return only strict JSON with keys:',
    'isReceipt (boolean), restaurantName, address, city, date (YYYY-MM-DD or null),',
    'items (array of {name, quantity, unitPrice}), subtotal, tax, tip, total, currency.',
    'If the image is not a receipt, return {"isReceipt":false}.',
    'Use numbers for money and quantity. Do not include markdown.',
  ].join(' ');
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function backoffMs(attempt: number, random: () => number): number {
  const base = 200 * 2 ** attempt;
  const jitter = Math.floor(random() * 150);
  return base + jitter;
}

function shouldRetry(status: number): boolean {
  return status === 429 || status >= 500;
}

async function callOnce(
  provider: VisionProvider,
  imageBase64: string,
  mimeType: string,
  options: Required<Pick<VisionClientOptions, 'timeoutMs'>> & VisionClientOptions,
): Promise<{ status: number; text: string } | { timeout: true } | { network: true }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: visionPrompt() },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${imageBase64}` },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    return { status: response.status, text };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return { timeout: true };
    return { network: true };
  } finally {
    clearTimeout(timer);
  }
}

function contentFromChatResponse(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = parsed.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text?: unknown }).text ?? '') : ''))
        .join('');
    }
    return null;
  } catch {
    return null;
  }
}

async function callProvider(
  provider: VisionProvider,
  imageBase64: string,
  mimeType: string,
  options: VisionClientOptions,
): Promise<VisionOutcome> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const retries = options.retries ?? 2;
  const sleep = options.sleep ?? sleepMs;
  const random = options.random ?? Math.random;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const result = await callOnce(provider, imageBase64, mimeType, { ...options, timeoutMs });
    if ('timeout' in result) {
      if (attempt === retries) return { ok: false, reason: 'timeout' };
      await sleep(backoffMs(attempt, random));
      continue;
    }
    if ('network' in result) {
      if (attempt === retries) return { ok: false, reason: 'provider' };
      await sleep(backoffMs(attempt, random));
      continue;
    }
    if (result.status >= 200 && result.status < 300) {
      const text = contentFromChatResponse(result.text);
      if (!text) return { ok: false, reason: 'provider', status: result.status };
      return { ok: true, text, provider: 'primary' };
    }
    if (shouldRetry(result.status) && attempt < retries) {
      await sleep(backoffMs(attempt, random));
      continue;
    }
    return { ok: false, reason: 'provider', status: result.status };
  }
  return { ok: false, reason: 'provider' };
}

export async function callVisionWithFallback(
  providers: { primary: VisionProvider | null; fallback: VisionProvider | null },
  imageBase64: string,
  mimeType: string,
  options: VisionClientOptions = {},
): Promise<VisionOutcome> {
  if (!providers.primary) return { ok: false, reason: 'unavailable' };

  const primary = await callProvider(providers.primary, imageBase64, mimeType, options);
  if (primary.ok) return primary;

  const retryable = primary.reason === 'timeout' || primary.status === 429 || (primary.status != null && primary.status >= 500);
  if (!retryable || !providers.fallback) return primary;

  const fallback = await callProvider(providers.fallback, imageBase64, mimeType, options);
  if (fallback.ok) return { ...fallback, provider: 'fallback' };
  return fallback;
}
