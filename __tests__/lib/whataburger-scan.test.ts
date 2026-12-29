import misread from '../fixtures/whataburger-misread.json';
import correct from '../fixtures/whataburger-correct.json';
import { checkScanConsistency } from '@/lib/scanLogic/scanConsistency';
import { validateVisionReceipt } from '@/lib/scanLogic/scanSchema';
import { runReceiptScanPipeline } from '@/lib/scanLogic/scanPipeline';

function chatResponse(payload: unknown, tokens = 1200): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(payload) } }],
      usage: { prompt_tokens: tokens, completion_tokens: 80, total_tokens: tokens + 80 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Whataburger receipt fixture', () => {
  it('flags the misread JSON as arithmetically inconsistent', () => {
    const parsed = validateVisionReceipt(misread);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const consistency = checkScanConsistency(parsed.receipt);
    expect(consistency.flag).toBe('inconsistent');
    expect(consistency.itemsTotal).not.toBeCloseTo(9.77, 2);
  });

  it('accepts a corrected Whataburger read, drops lane lines, and keeps free picante', () => {
    const parsed = validateVisionReceipt(correct);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.restaurantName.toLowerCase()).toBe('whataburger');
    expect(parsed.receipt.city).toBe('Callaway');
    expect(parsed.receipt.date).toBe('2023-02-04');
    expect(parsed.receipt.items.map((item) => item.name.toLowerCase()).join(' ')).not.toMatch(/lane a/);
    expect(parsed.receipt.items.some((item) => /easy ice/i.test(item.name))).toBe(true);
    const taquito = parsed.receipt.items.find((item) => /taquito/i.test(item.name));
    expect(taquito?.price).toBe(7.58);
    expect(taquito?.name).not.toMatch(/^2\s/);
    const picante = parsed.receipt.items.find((item) => /picante/i.test(item.name));
    expect(picante?.price).toBe(0);
    expect(picante?.quantity).toBe(5);
    expect(checkScanConsistency(parsed.receipt).flag).toBe('consistent');
  });

  it('retries once after an inconsistent provider read and keeps the better result', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(chatResponse(misread))
      .mockResolvedValueOnce(chatResponse(correct, 900));

    const result = await runReceiptScanPipeline(
      {
        VISION_API_KEY: 'k',
        VISION_MODEL: 'grok-4.20-0309-non-reasoning',
        VISION_FALLBACK_MODEL: 'grok-4.5',
      },
      'abc',
      'image/jpeg',
      { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0, sleep: async () => undefined },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.winningAttempt).toBe(2);
    expect(result.consistency.flag).toBe('consistent');
    expect(result.receipt.restaurantName.toLowerCase()).toBe('whataburger');
    expect(result.attempts).toHaveLength(2);
    expect(result.usage.totalTokens).toBeGreaterThan(0);
    const primaryCost = result.attempts[0]
      ? result.attempts[0].usage.totalTokens
      : 0;
    expect(result.estimatedCostUsd).toBeGreaterThan(0);
    expect(primaryCost).toBeGreaterThan(0);
  });

  it('does not retry a consistent first read', async () => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(chatResponse(correct));
    const result = await runReceiptScanPipeline(
      { VISION_API_KEY: 'k', VISION_MODEL: 'grok' },
      'abc',
      'image/jpeg',
      { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0 },
    );
    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    if (!result.ok) return;
    expect(result.winningAttempt).toBe(1);
  });
});
