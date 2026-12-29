import type { ScanConsistency } from './scanConsistency.ts';
import type { ScanImageQuality } from './scanImagePrep.ts';

export type ExtractionConfidence = 'high' | 'medium' | 'low';

export interface ExtractionAssessment {
  confidence: ExtractionConfidence;
  warning: string | null;
  retakeRecommended: boolean;
}

export function assessExtractionConfidence(
  consistency: ScanConsistency,
  quality: ScanImageQuality | null,
  receipt?: { items: { price: number }[]; discount: number | null },
): ExtractionAssessment {
  const poorImage = quality?.poor === true;
  const allComped =
    receipt != null &&
    receipt.items.length > 0 &&
    receipt.items.every((item) => item.price === 0) &&
    (receipt.discount ?? 0) > 0;
  if (allComped) {
    return {
      confidence: 'low',
      warning: 'Every item came back free and a discount was also read. Check each item before saving.',
      retakeRecommended: false,
    };
  }
  if (consistency.flag === 'inconsistent' || consistency.columnShift) {
    return {
      confidence: 'low',
      warning: poorImage
        ? 'This photo is hard to read and the totals did not add up. Check each item, or retake the photo.'
        : 'Please check the items. The scan totals did not add up. The printed total is kept.',
      retakeRecommended: poorImage,
    };
  }
  if (poorImage) {
    return {
      confidence: 'low',
      warning: 'This photo looks faded, blurry, or tilted. Check the items, or retake the photo.',
      retakeRecommended: true,
    };
  }
  if (consistency.flag === 'unknown' || (quality != null && quality.contrast < 0.28)) {
    return {
      confidence: 'medium',
      warning: 'Please check the items before saving.',
      retakeRecommended: false,
    };
  }
  return { confidence: 'high', warning: null, retakeRecommended: false };
}
