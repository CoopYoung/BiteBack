import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import {
  demoActionReports,
  demoDecideAppeal,
  demoDismissReports,
  demoHideTarget,
  demoIsModerator,
  demoListModerationActions,
  demoListOpenAppeals,
  demoListOpenReports,
  demoListOpenScoreFlags,
  demoListOwnAppeals,
  demoMyBlocks,
  demoSetBlock,
  demoSubmitAppeal,
  demoSubmitReport,
  demoReviewScoreFlag,
  demoUnhideTarget,
  isDemoMode,
} from '@/lib/demo';
import {
  appealNote,
  appealReason,
  isAppealTarget,
  isContentReportReason,
  isContentReportTarget,
  isModerationAction,
  isModerationActionTarget,
  reportNote,
} from '@/lib/moderation';
import type {
  AppealTarget,
  ContentAppeal,
  ContentReport,
  ContentReportReason,
  ContentReportTarget,
  ModerationAction,
  ModerationActionKind,
  ModerationActionTarget,
  OpenAppealGroup,
  OpenReportGroup,
  OpenScoreFlag,
} from '@/types';

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

export async function submitContentReport(input: {
  reporterId: string;
  targetType: ContentReportTarget;
  targetId: string;
  reason: ContentReportReason;
  note?: string;
}): Promise<ContentReport> {
  if (!isContentReportTarget(input.targetType)) {
    throw new Error('Failed to submit report: unknown target');
  }
  if (!isContentReportReason(input.reason)) {
    throw new Error('Failed to submit report: unknown reason');
  }
  const note = reportNote(input.note ?? '');
  if (isDemoMode()) {
    return demoSubmitReport({ ...input, note });
  }
  try {
    const { data, error } = await supabase
      .from('content_reports')
      .insert({
        reporter_id: input.reporterId,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason,
        note,
      })
      .select(
        'id, reporter_id, target_type, target_id, reason, note, status, reviewed_by, reviewed_at, created_at',
      )
      .single();
    if (error) throw error;
    return data as ContentReport;
  } catch (error) {
    throw new Error(
      `Failed to submit report: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchIsModerator(): Promise<boolean> {
  if (isDemoMode()) return demoIsModerator();
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('is_moderator');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return data === true;
  } catch (error) {
    throw new Error(
      `Failed to check moderator: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchOpenReportQueue(
  limit: number = 20,
  offset: number = 0,
): Promise<OpenReportGroup[]> {
  if (isDemoMode()) return demoListOpenReports(limit, offset);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_open_content_reports', {
        p_limit: limit,
        p_offset: offset,
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as OpenReportGroup[]).map((row) => ({
      ...row,
      reasons: Array.isArray(row.reasons) ? row.reasons : [],
      hidden: row.hidden === true,
    }));
  } catch (error) {
    throw new Error(
      `Failed to load reports: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function hideContentTarget(
  targetType: ContentReportTarget,
  targetId: string,
): Promise<void> {
  if (isDemoMode()) {
    demoHideTarget(targetType, targetId);
    return;
  }
  try {
    const { error } = await supabase.rpc('hide_content_target', {
      p_target_type: targetType,
      p_target_id: targetId,
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to hide content: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function unhideContentTarget(
  targetType: ContentReportTarget,
  targetId: string,
): Promise<void> {
  if (isDemoMode()) {
    demoUnhideTarget(targetType, targetId);
    return;
  }
  try {
    const { error } = await supabase.rpc('unhide_content_target', {
      p_target_type: targetType,
      p_target_id: targetId,
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to unhide content: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function dismissContentReports(
  targetType: ContentReportTarget,
  targetId: string,
): Promise<void> {
  if (isDemoMode()) {
    demoDismissReports(targetType, targetId);
    return;
  }
  try {
    const { error } = await supabase.rpc('review_content_reports', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_status: 'dismissed',
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to dismiss reports: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function actionContentReports(
  targetType: ContentReportTarget,
  targetId: string,
): Promise<void> {
  if (isDemoMode()) {
    demoActionReports(targetType, targetId);
    return;
  }
  try {
    const { error } = await supabase.rpc('review_content_reports', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_status: 'actioned',
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to action reports: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function submitContentAppeal(input: {
  targetType: AppealTarget;
  targetId: string;
  reason: string;
}): Promise<ContentAppeal> {
  if (!isAppealTarget(input.targetType)) {
    throw new Error('Could not send the appeal: unknown item');
  }
  const reason = appealReason(input.reason);
  if (isDemoMode()) {
    return demoSubmitAppeal({ ...input, reason });
  }
  try {
    const { data, error } = await supabase.rpc('submit_content_appeal', {
      p_target_type: input.targetType,
      p_target_id: input.targetId,
      p_reason: reason,
    });
    if (error) throw error;
    return data as ContentAppeal;
  } catch (error) {
    const message = errorMessage(error);
    if (message.includes('Too many writes')) {
      throw new Error('Too many writes. Try again later.');
    }
    if (
      errorCode(error) === '23505' ||
      message.includes('already') ||
      message.includes('duplicate') ||
      message.includes('unique')
    ) {
      throw new Error('You already appealed this item');
    }
    throw new Error(`Could not send the appeal: ${message}`);
  }
}

export async function fetchOwnAppeals(): Promise<ContentAppeal[]> {
  if (isDemoMode()) return demoListOwnAppeals();
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_own_content_appeals');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []) as ContentAppeal[];
  } catch (error) {
    throw new Error(
      `Could not load your appeals: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchOpenAppealQueue(
  limit: number = 20,
  offset: number = 0,
): Promise<OpenAppealGroup[]> {
  if (isDemoMode()) return demoListOpenAppeals(limit, offset);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_open_content_appeals', {
        p_limit: limit,
        p_offset: offset,
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as OpenAppealGroup[]).map((row) => ({
      ...row,
      reports: Array.isArray(row.reports) ? row.reports : [],
      hidden: row.hidden === true,
    }));
  } catch (error) {
    throw new Error(
      `Could not load appeals: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function decideContentAppeal(
  appealId: string,
  decision: 'upheld' | 'restored',
  note?: string,
): Promise<void> {
  const decisionNote = appealNote(note ?? '');
  if (isDemoMode()) {
    demoDecideAppeal(appealId, decision, decisionNote);
    return;
  }
  try {
    const { error } = await supabase.rpc('decide_content_appeal', {
      p_appeal_id: appealId,
      p_decision: decision,
      p_note: decisionNote,
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Could not save the appeal decision: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchModerationActions(
  action?: ModerationActionKind | null,
  targetType?: ModerationActionTarget | null,
  limit: number = 20,
  offset: number = 0,
): Promise<ModerationAction[]> {
  if (action && !isModerationAction(action)) {
    throw new Error('Could not load the action log: unknown action');
  }
  if (targetType && !isModerationActionTarget(targetType)) {
    throw new Error('Could not load the action log: unknown target');
  }
  if (isDemoMode()) return demoListModerationActions(action ?? null, targetType ?? null, limit, offset);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_moderation_actions', {
        p_action: action ?? null,
        p_target_type: targetType ?? null,
        p_limit: limit,
        p_offset: offset,
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as ModerationAction[]).map((row) => ({
      ...row,
      actor_name: row.actor_name ?? null,
      target_preview: row.target_preview ?? null,
      target_author_id: row.target_author_id ?? null,
      restaurant_name: row.restaurant_name ?? null,
      restaurant_city: row.restaurant_city ?? null,
      target_available: row.target_available === true,
      automatic: row.automatic === true,
      actor_deleted: row.actor_deleted === true,
    }));
  } catch (error) {
    throw new Error(
      `Could not load the action log: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchOpenScoreFlags(
  limit: number = 20,
  offset: number = 0,
): Promise<OpenScoreFlag[]> {
  if (isDemoMode()) return demoListOpenScoreFlags(limit, offset);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_open_score_flags', {
        p_limit: limit,
        p_offset: offset,
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []) as OpenScoreFlag[];
  } catch (error) {
    throw new Error(
      `Could not load score flags: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function reviewScoreFlag(
  flagId: string,
  decision: 'cleared' | 'confirmed',
): Promise<void> {
  if (isDemoMode()) {
    demoReviewScoreFlag(flagId, decision);
    return;
  }
  try {
    const { error } = await supabase.rpc('review_score_flag', {
      p_flag_id: flagId,
      p_decision: decision,
    });
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Could not review the score flag: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchMyBlocks(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoMyBlocks(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('user_blocks')
        .select('blocked_id')
        .eq('blocker_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []).map((row) => String((row as { blocked_id: string }).blocked_id));
  } catch (error) {
    throw new Error(
      `Failed to fetch blocks: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function setUserBlock(
  userId: string,
  targetId: string,
  blocked: boolean,
): Promise<void> {
  if (userId === targetId) throw new Error('Failed to update block: cannot block yourself');
  if (isDemoMode()) {
    demoSetBlock(userId, targetId, blocked);
    return;
  }
  try {
    if (blocked) {
      const { error } = await supabase.from('user_blocks').insert({
        blocker_id: userId,
        blocked_id: targetId,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      return;
    }
    const { error } = await supabase
      .from('user_blocks')
      .delete()
      .eq('blocker_id', userId)
      .eq('blocked_id', targetId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update block: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
