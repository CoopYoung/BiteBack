import {
  APPEAL_TARGETS as APPEAL_TARGET_LIST,
  CONTENT_REPORT_REASONS,
  CONTENT_REPORT_TARGETS,
  MODERATION_ACTION_TARGETS,
  MODERATION_ACTIONS,
  type AppealTarget,
  type ContentReportReason,
  type ContentReportTarget,
  type ModerationActionKind,
  type ModerationActionTarget,
} from '@/types';

export const REPORT_NOTE_MAX = 280;
export const APPEAL_REASON_MAX = 500;
export const APPEAL_NOTE_MAX = 500;
export const HIDDEN_PENDING_REVIEW = 'Hidden pending review';
export const APPEAL_TARGETS = APPEAL_TARGET_LIST;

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

export function isAppealTarget(value: string): value is AppealTarget {
  return (APPEAL_TARGETS as readonly string[]).includes(value);
}

export function isModerationAction(value: string): value is ModerationActionKind {
  return (MODERATION_ACTIONS as readonly string[]).includes(value);
}

export function isModerationActionTarget(value: string): value is ModerationActionTarget {
  return (MODERATION_ACTION_TARGETS as readonly string[]).includes(value);
}

export function appealReason(value: string): string {
  const text = value.trim();
  if (!text) throw new Error('Write a short reason for the appeal');
  if (text.length > APPEAL_REASON_MAX) throw new Error('Appeal reason is too long');
  return text;
}

export function appealNote(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  if (text.length > APPEAL_NOTE_MAX) throw new Error('Note is too long');
  return text;
}

export function reasonPlainLabel(reason: string | null | undefined): string | null {
  if (reason === 'spam') return 'spam';
  if (reason === 'harassment') return 'harassment';
  if (reason === 'inappropriate') return 'inappropriate content';
  if (reason === 'false_info') return 'false info';
  if (reason === 'other') return 'another reason';
  return null;
}

export function hiddenNoticeCopy(input: {
  targetType: AppealTarget;
  hidden: boolean;
  reason?: string | null;
  restaurantName?: string | null;
  verdict?: 'go' | 'avoid' | null;
}): string {
  const place = input.restaurantName?.trim() ?? '';
  let subject = 'Your post';
  if (input.targetType === 'review') {
    subject = place ? `Your review of ${place}` : 'Your review';
  } else if (input.targetType === 'comment') {
    subject = 'Your comment';
  } else if (input.verdict === 'go') {
    subject = place ? `Your Go verdict at ${place}` : 'Your Go verdict';
  } else if (input.verdict === 'avoid') {
    subject = place ? `Your Avoid verdict at ${place}` : 'Your Avoid verdict';
  }
  if (input.hidden) {
    const label = reasonPlainLabel(input.reason);
    if (!label) return `${subject} was hidden by a moderator. You can appeal.`;
    return `${subject} was hidden for ${label}. You can appeal.`;
  }
  return `${subject} is visible again.`;
}

export function appealDecisionCopy(input: {
  targetType: AppealTarget;
  restored: boolean;
  restaurantName?: string | null;
  verdict?: 'go' | 'avoid' | null;
  note?: string | null;
}): string {
  const hiddenLine = hiddenNoticeCopy({
    targetType: input.targetType,
    hidden: true,
    reason: 'spam',
    restaurantName: input.restaurantName,
    verdict: input.verdict,
  });
  const subject = hiddenLine.replace(/ was hidden for .*$/, '');
  let body = input.restored
    ? `${subject} is visible again after your appeal.`
    : `${subject} stays hidden after your appeal.`;
  const note = input.note?.trim();
  if (note) body = `${body} Note: ${note.slice(0, 180)}`;
  return body.slice(0, 280);
}

export const MODERATION_ACTION_LABELS: Record<ModerationActionKind, string> = {
  hide: 'Hide',
  unhide: 'Unhide',
  role_grant: 'Role granted',
  role_revoke: 'Role removed',
  appeal_uphold: 'Appeal upheld',
  appeal_restore: 'Appeal restored',
  score_flag: 'Score burst flagged',
  score_clear: 'Score burst cleared',
  score_confirm: 'Score burst confirmed',
};

export const AUTOMATIC_HIDE_ACTOR = 'Automatic (report threshold)';
export const DELETED_ACCOUNT_ACTOR = 'Deleted account';
export const SYSTEM_ACTOR = 'System';

export function moderationActorLabel(input: {
  actor_id: string | null;
  actor_name: string | null;
  automatic?: boolean;
  actor_deleted?: boolean;
  action?: ModerationActionKind | string;
}): string {
  // Burst detection logs a null actor too, but it is not a report-threshold hide.
  if (input.automatic) {
    return input.action === 'score_flag' ? SYSTEM_ACTOR : AUTOMATIC_HIDE_ACTOR;
  }
  if (input.actor_id == null) {
    return input.actor_deleted ? DELETED_ACCOUNT_ACTOR : SYSTEM_ACTOR;
  }
  return input.actor_name || 'Moderator';
}
