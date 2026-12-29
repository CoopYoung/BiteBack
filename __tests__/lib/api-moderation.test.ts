import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  actionContentReports,
  dismissContentReports,
  fetchIsModerator,
  fetchMyBlocks,
  fetchOpenReportQueue,
  decideContentAppeal,
  fetchModerationActions,
  fetchOpenAppealQueue,
  fetchOwnAppeals,
  hideContentTarget,
  setUserBlock,
  submitContentAppeal,
  submitContentReport,
  unhideContentTarget,
} from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('content moderation API', () => {
  it('inserts a report for the signed-in diner', async () => {
    const row = {
      id: 'rep-1',
      reporter_id: 'u1',
      target_type: 'post',
      target_id: 'p1',
      reason: 'spam',
      note: null,
      status: 'open',
      reviewed_by: null,
      reviewed_at: null,
      created_at: '2026-12-29T00:00:00.000Z',
    };
    mockSupabase.from.mockImplementation(() => ({
      insert: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({ data: row, error: null }),
        }),
      }),
    }));

    await expect(
      submitContentReport({
        reporterId: 'u1',
        targetType: 'post',
        targetId: 'p1',
        reason: 'spam',
      }),
    ).resolves.toMatchObject({ id: 'rep-1', reason: 'spam' });
  });

  it('asks is_moderator and lists the open queue', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({ data: true, error: null });
    await expect(fetchIsModerator()).resolves.toBe(true);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('is_moderator');

    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          target_type: 'post',
          target_id: 'p1',
          report_count: 2,
          reasons: ['spam'],
          latest_at: '2026-12-29T00:00:00.000Z',
          hidden: false,
          preview: 'Deal',
          author_id: 'u2',
        },
      ],
      error: null,
    });
    await expect(fetchOpenReportQueue()).resolves.toHaveLength(1);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_open_content_reports', {
      p_limit: 20,
      p_offset: 0,
    });
  });

  it('calls hide, unhide, dismiss, and action RPCs', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    await hideContentTarget('post', 'p1');
    await unhideContentTarget('post', 'p1');
    await dismissContentReports('post', 'p1');
    await actionContentReports('post', 'p1');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('hide_content_target', {
      p_target_type: 'post',
      p_target_id: 'p1',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('unhide_content_target', {
      p_target_type: 'post',
      p_target_id: 'p1',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('review_content_reports', {
      p_target_type: 'post',
      p_target_id: 'p1',
      p_status: 'dismissed',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('review_content_reports', {
      p_target_type: 'post',
      p_target_id: 'p1',
      p_status: 'actioned',
    });
  });

  it('reads and writes the diner block list', async () => {
    mockSupabase.from.mockImplementation(() => ({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ data: [{ blocked_id: 'u2' }], error: null }),
      }),
      insert: jest.fn().mockResolvedValue({ error: null }),
      delete: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          eq: jest.fn().mockResolvedValue({ error: null }),
        }),
      }),
    }));

    await expect(fetchMyBlocks('u1')).resolves.toEqual(['u2']);
    await expect(setUserBlock('u1', 'u2', true)).resolves.toBeUndefined();
    await expect(setUserBlock('u1', 'u2', false)).resolves.toBeUndefined();
    await expect(setUserBlock('u1', 'u1', true)).rejects.toThrow('cannot block yourself');
  });

  it('submits an appeal and lists moderator queues', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: {
        id: 'ap1',
        author_id: 'u1',
        target_type: 'review',
        target_id: 'r1',
        reason: 'It was a real lunch',
        status: 'open',
        decision_note: null,
        decided_by: null,
        decided_at: null,
        created_at: '2026-12-29T00:00:00.000Z',
      },
      error: null,
    });
    await expect(
      submitContentAppeal({ targetType: 'review', targetId: 'r1', reason: 'It was a real lunch' }),
    ).resolves.toMatchObject({ id: 'ap1' });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('submit_content_appeal', {
      p_target_type: 'review',
      p_target_id: 'r1',
      p_reason: 'It was a real lunch',
    });

    mockSupabase.rpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(fetchOwnAppeals()).resolves.toEqual([]);

    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'ap1',
          author_id: 'u1',
          target_type: 'review',
          target_id: 'r1',
          reason: 'It was a real lunch',
          created_at: '2026-12-29T00:00:00.000Z',
          preview: 'Crowd Kitchen',
          report_count: 3,
          reports: [],
          hidden: true,
        },
      ],
      error: null,
    });
    await expect(fetchOpenAppealQueue()).resolves.toHaveLength(1);

    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    await decideContentAppeal('ap1', 'restored', 'Looks fine');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('decide_content_appeal', {
      p_appeal_id: 'ap1',
      p_decision: 'restored',
      p_note: 'Looks fine',
    });

    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'act1',
          actor_id: 'mod-1',
          actor_name: 'Riley',
          action: 'hide',
          target_type: 'review',
          target_id: 'r1',
          target_preview: 'Fast lunch',
          target_available: true,
        },
      ],
      error: null,
    });
    await expect(fetchModerationActions('hide', 'review')).resolves.toEqual([
      expect.objectContaining({ id: 'act1', actor_name: 'Riley', target_available: true }),
    ]);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_moderation_actions', {
      p_action: 'hide',
      p_target_type: 'review',
      p_limit: 20,
      p_offset: 0,
    });
  });
});
