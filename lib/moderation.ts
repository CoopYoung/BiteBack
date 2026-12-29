import {
  CONTENT_REPORT_REASONS,
  CONTENT_REPORT_TARGETS,
  type ContentReportReason,
  type ContentReportTarget,
} from '@/types';

export const REPORT_NOTE_MAX = 280;
export const HIDDEN_PENDING_REVIEW = 'Hidden pending review';

export const REPORT_REASON_LABELS: Record<ContentReportReason, string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  inappropriate: 'Inappropriate',
  false_info: 'False info',
  other: 'Other',
};

export function isContentReportReason(value: string): value is ContentReportReason {
  return (CONTENT_REPORT_REASONS as readonly string[]).includes(value);
}

export function isContentReportTarget(value: string): value is ContentReportTarget {
  return (CONTENT_REPORT_TARGETS as readonly string[]).includes(value);
}

export function reportNote(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  return text.slice(0, REPORT_NOTE_MAX);
}

export function isHidden(hiddenAt: string | null | undefined): boolean {
  return typeof hiddenAt === 'string' && hiddenAt.length > 0;
}
