import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import {
  demoActionReports,
  demoDismissReports,
  demoHideTarget,
  demoIsModerator,
  demoListOpenReports,
  demoMyBlocks,
  demoSetBlock,
  demoSubmitReport,
  demoUnhideTarget,
  isDemoMode,
} from '@/lib/demo';
import { isContentReportReason, isContentReportTarget, reportNote } from '@/lib/moderation';
import type {
  ContentReport,
  ContentReportReason,
  ContentReportTarget,
  OpenReportGroup,
} from '@/types';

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
