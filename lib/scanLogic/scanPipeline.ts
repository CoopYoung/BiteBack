import { assessExtractionConfidence, type ExtractionAssessment } from './scanConfidence.ts';
import { checkScanConsistency, pickBetterScan, type ScanConsistency } from './scanConsistency.ts';
import {
  extractJsonObject,
  validateVisionReceipt,
  type ValidatedScan,
} from './scanSchema.ts';
import { prepareScanImage, type ScanImageQuality } from './scanImagePrep.ts';
import { readScanTimeouts } from './scanTimeouts.ts';
import {
  callVisionOnce,
  callVisionWithFallback,
  estimateScanCostUsd,
  readVisionProviders,
  VISION_RETRY_HINT,
  type VisionOutcome,
  type VisionUsage,
} from './visionClient.ts';

export interface ScanAttemptRecord {
  attempt: 1 | 2;
  provider: 'primary' | 'fallback';
  model: string;
  usage: VisionUsage;
  consistency: ScanConsistency['flag'];
}

export interface SuccessfulScanPipeline {
  ok: true;
  receipt: ValidatedScan;
  consistency: ScanConsistency;
  extraction: ExtractionAssessment;
  imageQuality: ScanImageQuality | null;
  winningAttempt: 1 | 2;
  attempts: ScanAttemptRecord[];
  usage: VisionUsage;
  model: string;
  provider: 'primary' | 'fallback';
  estimatedCostUsd: number;
  rawResponses: string[];
}

export interface FailedScanPipeline {
  ok: false;
  reason: 'timeout' | 'provider' | 'unavailable' | 'not_receipt' | 'unreadable';
  status?: number;
  attempts: ScanAttemptRecord[];
  usage: VisionUsage;
}

export type ScanPipelineResult = SuccessfulScanPipeline | FailedScanPipeline;

export interface ScanPipelineOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  totalBudgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  retries?: number;
  now?: () => number;
}

function addUsage(left: VisionUsage, right: VisionUsage): VisionUsage {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    completionTokens: left.completionTokens + right.completionTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function emptyUsage(): VisionUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

function parseVision(outcome: Extract<VisionOutcome, { ok: true }>): {
  receipt: ValidatedScan;
  consistency: ScanConsistency;
} | { reason: 'not_receipt' | 'unreadable' } {
  const parsed = validateVisionReceipt(extractJsonObject(outcome.text));
  if (!parsed.ok) return { reason: parsed.reason };
  return { receipt: parsed.receipt, consistency: checkScanConsistency(parsed.receipt) };
}

export async function runReceiptScanPipeline(
  env: Record<string, string | undefined>,
  imageBase64: string,
  mimeType: string,
  options: ScanPipelineOptions = {},
): Promise<ScanPipelineResult> {
  const providers = readVisionProviders(env);
  if (!providers.primary) {
    return { ok: false, reason: 'unavailable', attempts: [], usage: emptyUsage() };
  }

  const prepared = prepareScanImage(imageBase64, mimeType);
  imageBase64 = prepared.imageBase64;
  mimeType = prepared.mimeType;

  const timeouts = readScanTimeouts(env);
  const timeoutMs = options.timeoutMs ?? timeouts.timeoutMs;
  const fallbackTimeoutMs = timeouts.fallbackTimeoutMs;
  const totalBudgetMs = options.totalBudgetMs ?? timeouts.totalBudgetMs;
  const now = options.now ?? Date.now;
  const startedAt = now();
  const clientOptions = {
    fetchImpl: options.fetchImpl,
    timeoutMs,
    fallbackTimeoutMs,
    totalBudgetMs,
    sleep: options.sleep,
    retries: options.retries,
    startedAt,
    now,
  };

  const attempts: ScanAttemptRecord[] = [];
  const rawResponses: string[] = [];
  let usage = emptyUsage();

  const first = await callVisionWithFallback(providers, imageBase64, mimeType, clientOptions);
  if (!first.ok) {
    return { ok: false, reason: first.reason, status: first.status, attempts, usage };
  }
  usage = addUsage(usage, first.usage);
  rawResponses.push(first.text);
  const firstParsed = parseVision(first);
  if ('reason' in firstParsed) {
    return { ok: false, reason: firstParsed.reason, attempts, usage };
  }
  attempts.push({
    attempt: 1,
    provider: first.provider,
    model: first.model,
    usage: first.usage,
    consistency: firstParsed.consistency.flag,
  });

  let winner = {
    receipt: firstParsed.receipt,
    consistency: firstParsed.consistency,
    attempt: 1 as 1 | 2,
    model: first.model,
    provider: first.provider,
  };

  // Retry only a real arithmetic miss. Tax-inclusive and optional-tip receipts
  // stay on the first read so a second paid vision call is not spent.
  if (firstParsed.consistency.retryRecommended) {
    const remaining = totalBudgetMs - (now() - startedAt);
    if (remaining > 0) {
      const second = await callVisionOnce(
        providers.primary,
        imageBase64,
        mimeType,
        {
          ...clientOptions,
          retries: 0,
          timeoutMs,
          totalBudgetMs: remaining,
          startedAt: now(),
          retryHint: VISION_RETRY_HINT,
        },
        'primary',
      );
      if (second.ok) {
        usage = addUsage(usage, second.usage);
        rawResponses.push(second.text);
        const secondParsed = parseVision(second);
        if (!('reason' in secondParsed)) {
          attempts.push({
            attempt: 2,
            provider: second.provider,
            model: second.model,
            usage: second.usage,
            consistency: secondParsed.consistency.flag,
          });
          const chosen = pickBetterScan(
            { consistency: firstParsed.consistency, receipt: firstParsed.receipt, attempt: 1 as const, model: first.model, provider: first.provider },
            { consistency: secondParsed.consistency, receipt: secondParsed.receipt, attempt: 2 as const, model: second.model, provider: second.provider },
          );
          winner = chosen;
        }
      }
    }
  }

  return {
    ok: true,
    receipt: winner.receipt,
    consistency: winner.consistency,
    extraction: assessExtractionConfidence(winner.consistency, prepared.quality, winner.receipt),
    imageQuality: prepared.quality,
    winningAttempt: winner.attempt,
    attempts,
    usage,
    model: winner.model,
    provider: winner.provider,
    estimatedCostUsd: attempts.reduce(
      (sum, attempt) => sum + estimateScanCostUsd(attempt.model, attempt.usage),
      0,
    ),
    rawResponses,
  };
}
