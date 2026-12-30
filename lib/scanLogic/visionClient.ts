export interface VisionProvider {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface VisionUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface VisionCallResult {
  ok: true;
  text: string;
  provider: 'primary' | 'fallback';
  model: string;
  usage: VisionUsage;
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
  fallbackTimeoutMs?: number;
  totalBudgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  retries?: number;
  startedAt?: number;
  now?: () => number;
  retryHint?: string;
}

const DEFAULT_BASE_URL = 'https://api.x.ai/v1';
const EMPTY_USAGE: VisionUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

export function readVisionProviders(env: Record<string, string | undefined>): {
  primary: VisionProvider | null;
  fallback: VisionProvider | null;
} {
  const apiKey = env.VISION_API_KEY?.trim() ?? '';
  const model = env.VISION_MODEL?.trim() ?? '';
  const baseUrl = (env.VISION_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, '');
  const primary = apiKey && model ? { apiKey, model, baseUrl } : null;

  const fallbackModel = env.VISION_FALLBACK_MODEL?.trim() ?? '';
  const fallbackKey = env.VISION_FALLBACK_API_KEY?.trim() || apiKey;
  const fallbackBase = (env.VISION_FALLBACK_BASE_URL?.trim() || baseUrl).replace(/\/$/, '');
  const fallback =
    fallbackKey && fallbackModel && fallbackBase
      ? { apiKey: fallbackKey, model: fallbackModel, baseUrl: fallbackBase }
      : null;

  return { primary, fallback };
}

export function visionSystemPrompt(): string {
  return [
    'You extract restaurant receipts into strict JSON.',
    'Copy the restaurant name exactly as printed. Correct an obvious OCR typo of a well-known chain only when you are confident.',
    'Read the printed date and convert it to YYYY-MM-DD. If no date is printed, return date null and dateAsPrinted null. Do not guess or invent a date.',
    'US receipts print month/day/year. Most other countries print day/month/year. Copy dateAsPrinted exactly as printed, including separators.',
    'Set dateLegible to false when any date digit is cut off, blurred, or hard to read. Otherwise set dateLegible to true. If no date is printed, set dateLegible to null.',
    'Read each digit of the date carefully, including digits near the edge of the photo.',
    'city is the city name only, with no state or ZIP. Put state and postal code in optional state and postalCode fields.',
    'Ignore informational lines such as lane, order number, cashier, table, survey, or thank-you lines.',
    'Return only purchased food and drink items. Keep genuine free food items such as sauce packets with a count.',
    'Do not return modifiers, combo contents, included sides, discounts, comps, coupons, deposits, bottle returns, card or cash payment lines, change, running subtotals, tax, tip, or fees as items.',
    'Indented lines and modifiers such as EASY ICE, NO ONION, or a free dipping sauce belong to the previous item. Do not emit them as separate items.',
    'Keep discount and coupon amounts as negative numbers in a discount field, not as items.',
    'Match each price to the item printed on the same row. Do not slide the price column onto neighboring lines.',
    'total is the printed amount due. Do not replace it with a handwritten tip, handwritten sum, or optional service charge.',
    'If tax is included in the prices, set taxIncluded true and still copy the printed tax amount when shown.',
    'Strip a leading quantity from item names, but keep pack sizes such as 10 pc. quantity is the count. price is the LINE total. unitPrice is the per-unit price.',
    'Keep free items with price 0.',
    'If the image is not a receipt, return {"isReceipt":false}.',
    'Use numbers for money and quantity. Do not include markdown.',
  ].join(' ');
}

export function visionPrompt(retryHint?: string): string {
  return [
    'Read this restaurant receipt photo.',
    'Return only strict JSON with keys:',
    'isReceipt (boolean), restaurantName, address, city, state, postalCode,',
    'date (YYYY-MM-DD or null), dateAsPrinted (the date exactly as printed, or null), dateLegible (boolean or null),',
    'items (array of {name, quantity, unitPrice, price}),',
    'discount (positive number or null), taxIncluded (boolean),',
    'subtotal, tax, tip, total, currency.',
    'price is the line total. unitPrice is the price of one unit.',
    retryHint?.trim() ? retryHint.trim() : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export const VISION_RETRY_HINT =
  'The previous read did not add up. Re-read the photo. Match every price to the item on the same row. Keep discounts negative or in discount. Use the printed total, not handwriting. If no date is printed, return null.';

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

function asTokenCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed);
}

export function usageFromChatResponse(raw: string): VisionUsage {
  try {
    const parsed = JSON.parse(raw) as {
      usage?: {
        prompt_tokens?: unknown;
        completion_tokens?: unknown;
        total_tokens?: unknown;
        input_tokens?: unknown;
        output_tokens?: unknown;
      };
    };
    const usage = parsed.usage;
    if (!usage) return EMPTY_USAGE;
    const promptTokens = asTokenCount(usage.prompt_tokens ?? usage.input_tokens);
    const completionTokens = asTokenCount(usage.completion_tokens ?? usage.output_tokens);
    const totalTokens = asTokenCount(usage.total_tokens) || promptTokens + completionTokens;
    return { promptTokens, completionTokens, totalTokens };
  } catch {
    return EMPTY_USAGE;
  }
}

/** Documented typical cost for the recommended vision model is about $0.0006 per scan. */
export function estimateScanCostUsd(model: string, usage: VisionUsage): number {
  if (usage.totalTokens > 0) {
    const blendedPerMillion = model.includes('grok-4.5') ? 1.25 : 0.3;
    return Math.round((usage.totalTokens / 1_000_000) * blendedPerMillion * 1_000_000) / 1_000_000;
  }
  return 0.0006;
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
          { role: 'system', content: visionSystemPrompt() },
          {
            role: 'user',
            content: [
              { type: 'text', text: visionPrompt(options.retryHint) },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: 'high' },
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

function remainingBudgetMs(options: VisionClientOptions): number | null {
  if (options.totalBudgetMs == null) return null;
  const now = options.now ?? Date.now;
  const startedAt = options.startedAt ?? now();
  return options.totalBudgetMs - (now() - startedAt);
}

async function callProvider(
  provider: VisionProvider,
  imageBase64: string,
  mimeType: string,
  options: VisionClientOptions,
  providerLabel: 'primary' | 'fallback',
): Promise<VisionOutcome> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const retries = options.retries ?? 2;
  const sleep = options.sleep ?? sleepMs;
  const random = options.random ?? Math.random;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const remaining = remainingBudgetMs(options);
    if (remaining != null && remaining <= 0) return { ok: false, reason: 'timeout' };
    const attemptTimeout = remaining != null ? Math.max(1, Math.min(timeoutMs, remaining)) : timeoutMs;
    const result = await callOnce(provider, imageBase64, mimeType, { ...options, timeoutMs: attemptTimeout });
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
      return {
        ok: true,
        text,
        provider: providerLabel,
        model: provider.model,
        usage: usageFromChatResponse(result.text),
      };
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

  const startedAt = options.startedAt ?? (options.now ?? Date.now)();
  const timed = { ...options, startedAt };

  const primary = await callProvider(providers.primary, imageBase64, mimeType, timed, 'primary');
  if (primary.ok) return primary;

  const retryable = primary.reason === 'timeout' || primary.status === 429 || (primary.status != null && primary.status >= 500);
  if (!retryable || !providers.fallback) return primary;

  const remaining = remainingBudgetMs(timed);
  if (remaining != null && remaining <= 0) return primary;

  const fallbackTimeoutMs = options.fallbackTimeoutMs ?? timed.timeoutMs ?? 40_000;
  const fallback = await callProvider(
    providers.fallback,
    imageBase64,
    mimeType,
    { ...timed, timeoutMs: fallbackTimeoutMs },
    'fallback',
  );
  if (fallback.ok) return fallback;
  return fallback;
}

export async function callVisionOnce(
  provider: VisionProvider,
  imageBase64: string,
  mimeType: string,
  options: VisionClientOptions = {},
  providerLabel: 'primary' | 'fallback' = 'primary',
): Promise<VisionOutcome> {
  return callProvider(provider, imageBase64, mimeType, options, providerLabel);
}
