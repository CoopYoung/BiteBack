import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  TextInput,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteOwnReceipt,
  createPostComment,
  deleteOwnPost,
  deleteOwnPostComment,
  fetchFollowing,
  fetchMyPostLikes,
  fetchUnreadNotificationCount,
  fetchPostComments,
  fetchMyMonthlyInsights,
  fetchRecentReceipts,
  fetchRecentPosts,
  setFollow,
  setPostLike,
  submitContentReport,
  subscribeToPosts,
  subscribeToUserReceipts,
  type MonthlyInsights,
  type TimeIdCursor,
} from '@/lib/api';
import { HiddenBadge } from '@/components/HiddenBadge';
import { ReportSheet } from '@/components/ReportSheet';
import { showAlert } from '@/lib/alert';
import { commentBody } from '@/lib/comments';
import { isHidden } from '@/lib/moderation';
import { writeFailureMessage } from '@/lib/writeErrors';
import { coalesceAsync } from '@/lib/coalesce';
import { isUnfinishedDraft } from '@/lib/drafts';
import { getScoreColor, formatCurrency, formatDate, asNumber } from '@/lib/utils';
import {
  ContentReportReason,
  ContentReportTarget,
  Post,
  PostComment,
  Receipt,
} from '@/types';
import { COLORS, THEME } from '@/constants/colors';
import { ListSkeleton } from '@/components/ListSkeleton';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { RowMotion } from '@/components/RowMotion';
import { EmptyState } from '@/components/EmptyState';
import { shouldShowBudgetNudge } from '@/lib/insights';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { ListRow } from '@/components/ListRow';
import { AuroraBackdrop } from '@/components/AuroraBackdrop';
import { CountUp } from '@/components/CountUp';
import { PressableScale } from '@/components/PressableScale';
import { StaggeredEntrance } from '@/components/StaggeredEntrance';

function cursorFrom(row: { id: string; created_at: string }): TimeIdCursor {
  return { id: row.id, createdAt: row.created_at };
}

function sharedScore(value: Post['calories_per_dollar']): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export default function HomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ postId?: string }>();
  const { user, refreshUser } = useAuth();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [feed, setFeed] = useState<'everyone' | 'following'>('everyone');
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const pendingLikes = useRef(new Set<string>());
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [thread, setThread] = useState<PostComment[]>([]);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [unreadNotes, setUnreadNotes] = useState(0);
  const threadRequest = useRef(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: ContentReportTarget;
    id: string;
    title: string;
  } | null>(null);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [postsLoadingMore, setPostsLoadingMore] = useState(false);
  const postsCursor = useRef<TimeIdCursor | null>(null);
  const POST_PAGE = 5;
  const [insights, setInsights] = useState<MonthlyInsights | null>(null);
  const [exitingReceiptId, setExitingReceiptId] = useState<string | null>(null);

  const loadReceipts = useCallback(async (options?: { silent?: boolean }) => {
    if (!user?.id) return;

    if (!options?.silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const data = await fetchRecentReceipts(user.id, 5);
      setReceipts(data);
      if (options?.silent) setError(null);
    } catch (err) {
      if (!options?.silent) setError('Failed to load recent scans');
    } finally {
      if (!options?.silent) setIsLoading(false);
    }
  }, [user?.id]);

  const loadInsights = useCallback(async () => {
    if (!user?.id) return;
    try {
      setInsights(await fetchMyMonthlyInsights(user.id));
    } catch {
      setInsights(null);
    }
  }, [user?.id]);

  const loadUnread = useCallback(async () => {
    if (!user?.id) return;
    try {
      setUnreadNotes(await fetchUnreadNotificationCount(user.id));
    } catch {
      setUnreadNotes(0);
    }
  }, [user?.id]);

  const routePostId = Array.isArray(params.postId) ? params.postId[0] : params.postId;
  const openedRoutePost = useRef<string | null>(null);

  const loadFollowing = useCallback(async () => {
    if (!user?.id) return;
    try {
      setFollowingIds(await fetchFollowing(user.id));
    } catch {
      setFollowingIds([]);
    }
  }, [user?.id]);

  const loadPosts = useCallback(async () => {
    setPostError(null);
    try {
      if (feed === 'following') {
        const ids = user?.id ? await fetchFollowing(user.id) : [];
        setFollowingIds(ids);
        const page = await fetchRecentPosts(POST_PAGE, { authorIds: ids });
        setPosts(page);
        setPostsHasMore(page.length === POST_PAGE);
        const last = page[page.length - 1];
        postsCursor.current = last ? cursorFrom(last) : null;
        return;
      }
      const page = await fetchRecentPosts(POST_PAGE);
      setPosts(page);
      setPostsHasMore(page.length === POST_PAGE);
      const last = page[page.length - 1];
      postsCursor.current = last ? cursorFrom(last) : null;
    } catch (err) {
      setPostError('Could not load community scores');
    }
  }, [feed, user?.id]);

  const loadMorePosts = useCallback(() => {
    if (!postsHasMore || postsLoadingMore || postError) return;
    setPostsLoadingMore(true);
    void (async () => {
      try {
        const page =
          feed === 'following'
            ? await fetchRecentPosts(POST_PAGE, { authorIds: followingIds, cursor: postsCursor.current })
            : await fetchRecentPosts(POST_PAGE, { cursor: postsCursor.current });
        setPosts((current) => {
          const next = [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))];
          const last = next[next.length - 1];
          postsCursor.current = last ? cursorFrom(last) : postsCursor.current;
          return next;
        });
        setPostsHasMore(page.length === POST_PAGE);
      } catch {
        showAlert('Error', 'Could not load more scores');
      } finally {
        setPostsLoadingMore(false);
      }
    })();
  }, [feed, followingIds, postError, postsHasMore, postsLoadingMore]);

  const loadLikes = useCallback(async () => {
    if (!user?.id) return;
    try {
      setLikedIds(new Set(await fetchMyPostLikes(user.id)));
    } catch {
      setLikedIds(new Set());
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadReceipts();
      void loadPosts();
      void loadLikes();
      void loadFollowing();
      void loadUnread();
      void loadInsights();
    }, [loadFollowing, loadInsights, loadLikes, loadReceipts, loadPosts, loadUnread])
  );

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const reloadReceipts = coalesceAsync(() => {
      if (!active) return Promise.resolve();
      return Promise.all([loadReceipts({ silent: true }), refreshUser()]);
    });
    const reloadPosts = coalesceAsync(() => {
      if (!active) return Promise.resolve();
      return Promise.all([loadPosts(), loadLikes()]);
    });
    const unsubscribeReceipts = subscribeToUserReceipts(user.id, () => {
      reloadReceipts();
    });
    const unsubscribePosts = subscribeToPosts(() => {
      reloadPosts();
    });
    return () => {
      active = false;
      unsubscribeReceipts();
      unsubscribePosts();
    };
  }, [user?.id, loadLikes, loadReceipts, loadPosts, refreshUser]);

  const handleLike = useCallback(
    (item: Post) => {
      if (!user?.id || pendingLikes.current.has(item.id)) return;
      const nextLiked = !likedIds.has(item.id);
      pendingLikes.current.add(item.id);
      void (async () => {
        try {
          await setPostLike(user.id, item.id, nextLiked);
          await Promise.all([loadPosts(), loadLikes()]);
        } catch (err) {
          showAlert('Error', writeFailureMessage(err, 'Could not update this like'));
        } finally {
          pendingLikes.current.delete(item.id);
        }
      })();
    },
    [likedIds, loadLikes, loadPosts, user?.id]
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void (async () => {
      try {
        await Promise.all([
          loadReceipts({ silent: true }),
          loadPosts(),
          loadLikes(),
          loadFollowing(),
          loadUnread(),
          loadInsights(),
        ]);
      } finally {
        setRefreshing(false);
      }
    })();
  }, [loadFollowing, loadInsights, loadLikes, loadPosts, loadReceipts, loadUnread]);

  const handleDeletePost = useCallback(
    (item: Post) => {
      if (!user?.id || item.user_id !== user.id) return;
      showAlert('Delete post', 'This score will leave the community feed.', [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteOwnPost(user.id, item.id);
                if (openPostId === item.id) setOpenPostId(null);
                await loadPosts();
              } catch {
                showAlert('Error', 'Could not delete this post');
              }
            })();
          },
        },
      ]);
    },
    [loadPosts, openPostId, user?.id]
  );

  const handleFollow = useCallback(
    (item: Post) => {
      if (!user?.id || !item.user_id || item.user_id === user.id) return;
      const next = !followingIds.includes(item.user_id);
      void (async () => {
        try {
          await setFollow(user.id, item.user_id, next);
          await Promise.all([loadFollowing(), loadPosts()]);
        } catch (err) {
          showAlert('Error', writeFailureMessage(err, 'Could not update this follow'));
        }
      })();
    },
    [followingIds, loadFollowing, loadPosts, user?.id]
  );

  const openThread = useCallback((postId: string) => {
    if (openPostId === postId) {
      setOpenPostId(null);
      return;
    }
    const request = threadRequest.current + 1;
    threadRequest.current = request;
    setOpenPostId(postId);
    setDraft('');
    setThread([]);
    setThreadError(null);
    void (async () => {
      try {
        const rows = await fetchPostComments(postId);
        if (threadRequest.current !== request) return;
        setThread(rows);
      } catch {
        if (threadRequest.current !== request) return;
        setThreadError('Could not load comments');
      }
    })();
  }, [openPostId]);

  useEffect(() => {
    const postId = routePostId?.trim();
    if (!postId || openedRoutePost.current === postId) return;
    openedRoutePost.current = postId;
    openThread(postId);
  }, [openThread, routePostId]);

  const handleSendComment = useCallback(() => {
    const text = commentBody(draft);
    if (!user?.id || !openPostId || !text || sendingComment) return;
    setSendingComment(true);
    void (async () => {
      try {
        await createPostComment(user.id, openPostId, text);
        setDraft('');
        const [rows] = await Promise.all([fetchPostComments(openPostId), loadPosts()]);
        setThread(rows);
      } catch (err) {
        showAlert('Error', writeFailureMessage(err, 'Could not post this comment'));
      } finally {
        setSendingComment(false);
      }
    })();
  }, [draft, loadPosts, openPostId, sendingComment, user?.id]);

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      if (!user?.id || !openPostId) return;
      void (async () => {
        try {
          await deleteOwnPostComment(user.id, commentId);
          const [rows] = await Promise.all([fetchPostComments(openPostId), loadPosts()]);
          setThread(rows);
        } catch {
          showAlert('Error', 'Could not delete this comment');
        }
      })();
    },
    [loadPosts, openPostId, user?.id]
  );

  const handleReportSubmit = useCallback(
    (reason: ContentReportReason, note: string) => {
      if (!user?.id || !reportTarget) return;
      const target = reportTarget;
      setReportTarget(null);
      showAlert('Submit report', 'Send this report for review?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Report',
          onPress: () => {
            void (async () => {
              try {
                await submitContentReport({
                  reporterId: user.id,
                  targetType: target.type,
                  targetId: target.id,
                  reason,
                  note,
                });
                showAlert('Report sent', 'Thanks. We will review this.');
                await loadPosts();
              } catch (err) {
                showAlert('Error', writeFailureMessage(err, 'Could not send this report'));
              }
            })();
          },
        },
      ]);
    },
    [loadPosts, reportTarget, user?.id],
  );

  const renderPost = useCallback(
    ({ item }: { item: Post }) => {
      const score = sharedScore(item.calories_per_dollar);
      const liked = likedIds.has(item.id);
      const open = openPostId === item.id;
      return (
        <View style={styles.postCard}>
          <View style={styles.authorRow}>
            <TouchableOpacity
              testID="home-post-author-link"
              onPress={() => {
                if (!item.user_id) return;
                router.push({ pathname: '/(tabs)/diner', params: { userId: item.user_id } });
              }}
            >
              <Text testID="home-post-author" style={styles.postAuthor}>
                {item.author_name?.trim() || 'Diner'}
              </Text>
            </TouchableOpacity>
            {item.user_id === user?.id ? (
              <TouchableOpacity testID="home-post-delete" onPress={() => handleDeletePost(item)}>
                <Text style={styles.discardText}>Delete</Text>
              </TouchableOpacity>
            ) : null}
            {item.user_id && item.user_id !== user?.id ? (
              <TouchableOpacity testID="home-post-follow" onPress={() => handleFollow(item)}>
                <Text style={[styles.likeText, followingIds.includes(item.user_id) && styles.likeTextOn]}>
                  {followingIds.includes(item.user_id) ? 'Following' : 'Follow'}
                </Text>
              </TouchableOpacity>
            ) : null}
            {item.user_id && item.user_id !== user?.id ? (
              <TouchableOpacity
                testID="home-post-report"
                accessibilityRole="button"
                accessibilityLabel="Report post"
                onPress={() =>
                  setReportTarget({ type: 'post', id: item.id, title: 'Report this post' })
                }
              >
                <Text style={styles.discardText}>Report</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {isHidden(item.hidden_at) ? <HiddenBadge testID="home-post-hidden" /> : null}
          {isHidden(item.hidden_at) && item.user_id === user?.id ? (
            <TouchableOpacity
              testID="home-post-appeal"
              accessibilityRole="button"
              accessibilityLabel="Appeal hidden post"
              onPress={() =>
                router.push({
                  pathname: '/(tabs)/appeal',
                  params: { targetType: 'post', targetId: item.id },
                })
              }
            >
              <Text style={styles.discardText}>Appeal</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.receiptHeader}>
            <Text style={styles.postCaption}>
              {item.verdict
                ? `${item.verdict === 'go' ? 'Go' : 'Avoid'}${item.restaurant_name ? `, ${item.restaurant_name}` : ''}${item.caption ? `, ${item.caption}` : ''}`
                : item.caption || 'Shared a score'}
            </Text>
            {score == null ? null : (
              <Text
                testID="home-post-score"
                style={[styles.value, { color: getScoreColor(score) }]}
              >
                {score.toFixed(0)} cal/$
              </Text>
            )}
          </View>
          <View style={styles.receiptFooter}>
            <Text style={styles.date}>{formatDate(item.created_at)}</Text>
            <View style={styles.postActions}>
              <TouchableOpacity
                testID="home-post-like"
                onPress={() => handleLike(item)}
                style={styles.likeButton}
              >
                <Text style={[styles.likeText, liked && styles.likeTextOn]}>
                  {liked ? 'Liked' : 'Like'}
                </Text>
                <Text testID="home-post-likes" style={styles.likeCount}>
                  {asNumber(item.likes_count)}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="home-post-comments"
                onPress={() => openThread(item.id)}
                style={styles.likeButton}
              >
                <Text style={[styles.likeText, open && styles.likeTextOn]}>
                  {open ? 'Hide' : 'Comment'}
                </Text>
                <Text testID="home-post-comment-count" style={styles.likeCount}>
                  {asNumber(item.comments_count)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          {open ? (
            <View style={styles.thread}>
              {threadError ? (
                <Text style={styles.threadError}>{threadError}</Text>
              ) : thread.length === 0 ? (
                <Text testID="home-comments-empty" style={styles.threadEmpty}>
                  No comments yet
                </Text>
              ) : (
                thread.map((comment) => (
                  <View key={comment.id} style={styles.commentRow}>
                    <Text testID="home-comment" style={styles.commentBody}>
                      <Text style={styles.commentName}>{comment.display_name} </Text>
                      {comment.body}
                    </Text>
                    {isHidden(comment.hidden_at) ? <HiddenBadge testID="home-comment-hidden" /> : null}
                    {isHidden(comment.hidden_at) && comment.user_id === user?.id ? (
                      <TouchableOpacity
                        testID="home-comment-appeal"
                        accessibilityRole="button"
                        accessibilityLabel="Appeal hidden comment"
                        onPress={() =>
                          router.push({
                            pathname: '/(tabs)/appeal',
                            params: { targetType: 'comment', targetId: comment.id },
                          })
                        }
                      >
                        <Text style={styles.discardText}>Appeal</Text>
                      </TouchableOpacity>
                    ) : null}
                    {comment.user_id === user?.id ? (
                      <TouchableOpacity
                        testID="home-comment-delete"
                        onPress={() => handleDeleteComment(comment.id)}
                      >
                        <Text style={styles.discardText}>Delete</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        testID="home-comment-report"
                        accessibilityRole="button"
                        accessibilityLabel="Report comment"
                        onPress={() =>
                          setReportTarget({
                            type: 'comment',
                            id: comment.id,
                            title: 'Report this comment',
                          })
                        }
                      >
                        <Text style={styles.discardText}>Report</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))
              )}
              <View style={styles.commentComposer}>
                <TextInput
                  testID="home-comment-input"
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Add a comment"
                  placeholderTextColor={COLORS.gray500}
                  maxLength={280}
                  style={styles.commentInput}
                />
                <TouchableOpacity
                  testID="home-comment-send"
                  onPress={handleSendComment}
                  disabled={sendingComment || commentBody(draft).length === 0}
                  style={styles.commentSend}
                >
                  <Text style={styles.commentSendText}>{sendingComment ? '...' : 'Post'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      );
    },
    [draft, followingIds, handleDeleteComment, handleDeletePost, handleFollow, handleLike, handleSendComment, likedIds, openPostId, openThread, sendingComment, thread, threadError, user?.id]
  );

  const handleReceiptPress = useCallback(
    (receiptId: string) => {
      router.push({ pathname: '/(tabs)/results', params: { receiptId } });
    },
    [router]
  );

  const handleDiscard = useCallback(
    (receiptId: string) => {
      showAlert(
        'Discard scan',
        'This unfinished scan and its photo will be deleted.',
        [
          { text: 'Keep', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setExitingReceiptId(receiptId);
            },
          },
        ]
      );
    },
    []
  );

  const renderReceiptItem = useCallback(
    ({ item }: { item: Receipt }) => {
      const unfinished = isUnfinishedDraft(item);
      return (
        <RowMotion
          exiting={exitingReceiptId === item.id}
          onExited={() => {
            void (async () => {
              try {
                await deleteOwnReceipt(item.id);
                await loadReceipts();
              } catch {
                showAlert('Error', 'Could not discard this scan');
              } finally {
                setExitingReceiptId(null);
              }
            })();
          }}
        >
        <View style={[styles.receiptCard, unfinished && styles.draftCard]}>
          <TouchableOpacity
            testID="home-receipt-card"
            onPress={() => handleReceiptPress(item.id)}
            activeOpacity={0.7}
          >
            <View style={styles.receiptHeader}>
              <Icon name="receipt" size={18} color={COLORS.gray400} />
              <Text testID="home-receipt-name" style={styles.restaurantName}>
                {unfinished ? 'Unfinished scan' : item.restaurant_name}
              </Text>
              {unfinished ? (
                <Text testID="home-receipt-draft" style={styles.draftBadge}>
                  Unfinished
                </Text>
              ) : (
                <Text
                  style={[
                    styles.value,
                    { color: getScoreColor(item.calories_per_dollar ?? 0) },
                  ]}
                >
                  {asNumber(item.calories_per_dollar).toFixed(0)} cal/$
                </Text>
              )}
            </View>
            <View style={styles.receiptFooter}>
              <Text style={styles.stats}>
                {unfinished
                  ? 'Finish or discard this scan'
                  : `${item.total_calories} cal, ${formatCurrency(item.total)}`}
              </Text>
              {unfinished ? null : (
                <Text style={styles.date}>{formatDate(item.created_at)}</Text>
              )}
            </View>
          </TouchableOpacity>
          {unfinished ? (
            <TouchableOpacity
              testID="home-receipt-discard"
              onPress={() => handleDiscard(item.id)}
              style={styles.discardButton}
            >
              <Text style={styles.discardText}>Discard</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        </RowMotion>
      );
    },
    [exitingReceiptId, handleDiscard, handleReceiptPress, loadReceipts]
  );

  const keyExtractor = useCallback((item: Receipt) => item.id, []);

  const scoredReceipts = receipts.filter((row) => row.total > 0);
  const recentSpend = scoredReceipts.reduce((sum, row) => sum + row.total, 0);
  const monthSpend = insights?.spent ?? recentSpend;
  const avgBitter =
    insights?.avgBitterScale == null ? 'No data' : String(Math.round(insights.avgBitterScale));

  const renderListHeader = () => (
    <>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={styles.identity}>
            <Avatar name={user?.display_name} handle={user?.username} size={40} testID="home-avatar" />
            <View style={styles.identityCopy}>
              <Text testID="home-username" style={styles.username}>
                {user?.display_name || 'Friend'}
              </Text>
              <Text testID="home-week-summary" style={styles.welcome}>
                {scoredReceipts.length} meals saved, {formatCurrency(recentSpend)} spent
              </Text>
            </View>
          </View>
          <TouchableOpacity
            testID="home-notifications"
            onPress={() => router.push('/(tabs)/notifications')}
            style={styles.noteButton}
            accessibilityRole="button"
            accessibilityLabel={unreadNotes > 0 ? `Notifications, ${unreadNotes} unread` : 'Notifications'}
          >
            <Icon name="bell" size={22} color={COLORS.white} />
            {unreadNotes > 0 ? (
              <Text testID="home-notification-count" style={styles.noteCount}>
                {unreadNotes}
              </Text>
            ) : null}
          </TouchableOpacity>
        </View>
      </View>

      <StaggeredEntrance index={0} appearanceKey="home-hero">
      <Card testID="home-hero" raised style={styles.hero}>
        <Text style={styles.heroLabel}>{insights ? 'This month' : 'Recent meals'}</Text>
        <CountUp
          testID="home-hero-spend"
          value={monthSpend}
          format={formatCurrency}
          appearanceKey="home-hero-spend"
          style={styles.heroSpend}
        />
        <Text style={styles.heroSpendLabel}>Spent</Text>
        <View style={styles.heroSecondary}>
          <View testID="home-hero-bitter" style={styles.heroSecondaryItem}>
            {insights?.avgBitterScale == null ? (
              <Text style={styles.heroSecondaryValue}>{avgBitter}</Text>
            ) : (
              <CountUp
                value={Math.round(insights.avgBitterScale)}
                appearanceKey="home-hero-bitter"
                style={styles.heroSecondaryValue}
              />
            )}
            <Text style={styles.heroSecondaryLabel}>Avg score</Text>
          </View>
          <View testID="home-hero-best" style={styles.heroSecondaryItem}>
            <CountUp
              value={asNumber(user?.best_value_score)}
              format={(value) => value.toFixed(0)}
              appearanceKey="home-hero-best"
              style={styles.heroSecondaryValue}
            />
            <Text style={styles.heroSecondaryLabel}>Best cal/$</Text>
          </View>
        </View>
        <PressableScale
          style={styles.scanButton}
          haptic="light"
          onPress={() => router.push('/(tabs)/scan')}
          accessibilityRole="button"
          accessibilityLabel="Scan receipt"
        >
          <Icon name="camera" size={22} color={COLORS.onAccent} />
          <Text style={styles.scanButtonText}>Scan receipt</Text>
        </PressableScale>
      </Card>
      </StaggeredEntrance>

      {shouldShowBudgetNudge(insights) ? (
        <TouchableOpacity
          testID="home-budget-nudge"
          style={styles.nudgeBanner}
          onPress={() => router.push('/(tabs)/insights')}
        >
          <Text style={styles.nudgeText}>
            At this pace you will spend about {formatCurrency(insights?.projectedSpend)} this
            month, above your {formatCurrency(insights?.budget)} budget.
          </Text>
        </TouchableOpacity>
      ) : null}

      <StaggeredEntrance index={1} appearanceKey="home-actions">
      <Card padded={false} style={styles.actionList}>
        <ListRow
          inset
          testID="home-insights"
          title="Monthly insights"
          leading={<Icon name="scale" size={20} color={COLORS.gray400} />}
          onPress={() => router.push('/(tabs)/insights')}
        />
        <ListRow
          inset
          testID="home-picks"
          title="Crowd picks"
          leading={<Icon name="star" size={20} color={COLORS.gray400} />}
          onPress={() => router.push('/(tabs)/picks')}
        />
        <ListRow
          inset
          testID="home-discover"
          title="Discover"
          leading={<Icon name="compass" size={20} color={COLORS.gray400} />}
          onPress={() => router.push('/(tabs)/discover')}
        />
      </Card>
      </StaggeredEntrance>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Recent scans</Text>
        <TouchableOpacity
          testID="home-see-history"
          onPress={() => router.push('/(tabs)/history')}
        >
          <Text style={styles.seeAll}>All scans</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const renderEmpty = () => {
    if (isLoading) {
      return null;
    }
    if (error) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity onPress={() => loadReceipts()} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <EmptyState
        testID="home-empty"
        icon={<Icon name="camera" size={32} color={COLORS.gray300} />}
        title="No scans yet"
        body="Scan a receipt to see calories per dollar for your first meal."
        ctaLabel="Scan a receipt"
        onCtaPress={() => router.push('/(tabs)/scan')}
      />
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <AuroraBackdrop />
      <SkeletonCrossfade
        loading={isLoading && receipts.length === 0}
        skeleton={<ListSkeleton testID="home-skeleton" accessibilityLabel="Loading recent scans" />}
        style={styles.flex}
      >
      <FlatList
        testID="home-list"
        data={receipts}
        refreshControl={
          <RefreshControl
            testID="home-refresh"
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
          />
        }
        renderItem={renderReceiptItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={renderListHeader}
        ListEmptyComponent={renderEmpty}
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          <View style={styles.community}>
            <Text style={styles.sectionTitle}>Community</Text>
            <View style={styles.feedRow}>
              <Chip
                testID="home-feed-everyone"
                label="Everyone"
                selected={feed === 'everyone'}
                onPress={() => setFeed('everyone')}
              />
              <Chip
                testID="home-feed-following"
                label="Following"
                selected={feed === 'following'}
                onPress={() => setFeed('following')}
              />
            </View>
            {postError ? <Text style={styles.emptyText}>{postError}</Text> : null}
            <FlatList
              data={posts}
              renderItem={renderPost}
              keyExtractor={(item) => item.id}
              scrollEnabled={false}
              ListEmptyComponent={
                postError ? null : (
                  <Text
                    testID={feed === 'following' ? 'home-feed-empty' : 'home-feed-empty-everyone'}
                    style={styles.emptyText}
                  >
                    {feed === 'following'
                      ? 'Follow a diner to see their scores'
                      : 'No shared scores yet'}
                  </Text>
                )
              }
            />
            {postsLoadingMore ? (
              <ActivityIndicator testID="home-feed-loading-more" color={COLORS.white} />
            ) : postsHasMore ? (
              <TouchableOpacity testID="home-feed-load-more" onPress={loadMorePosts}>
                <Text style={styles.seeAll}>Load more scores</Text>
              </TouchableOpacity>
            ) : posts.length > 0 ? (
              <Text testID="home-feed-end" style={styles.emptyText}>
                No more scores
              </Text>
            ) : null}
          </View>
        }
        contentContainerStyle={styles.content}
      />
      </SkeletonCrossfade>
      <ReportSheet
        visible={reportTarget != null}
        title={reportTarget?.title ?? 'Report'}
        onCancel={() => setReportTarget(null)}
        onSubmit={handleReportSubmit}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  header: {
    marginBottom: THEME.spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    flex: 1,
  },
  identityCopy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  noteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.xs,
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.sm,
  },
  noteCount: {
    color: COLORS.onAccent,
    backgroundColor: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.bold,
    minWidth: 24,
    textAlign: 'center',
    borderRadius: THEME.borderRadius.full,
    overflow: 'hidden',
    paddingHorizontal: THEME.spacing.xs,
    fontVariant: ['tabular-nums'],
  },
  welcome: {
    fontSize: THEME.fonts.sm,
    color: COLORS.textSecondary,
  },
  username: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
    color: COLORS.white,
  },
  hero: {
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  heroLabel: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  heroSpend: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.display,
    fontVariant: ['tabular-nums'],
  },
  heroSpendLabel: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.regular,
  },
  heroSecondary: {
    flexDirection: 'row',
    gap: THEME.spacing.lg,
  },
  heroSecondaryItem: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  heroSecondaryValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
    fontVariant: ['tabular-nums'],
  },
  heroSecondaryLabel: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.regular,
  },
  actionList: {
    marginBottom: THEME.spacing.lg,
    overflow: 'hidden',
  },
  nudgeBanner: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  nudgeText: {
    color: COLORS.warning,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  scanButton: {
    backgroundColor: COLORS.primary,
    minHeight: THEME.minTouch,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.sm,
  },
  scanButtonText: {
    color: COLORS.onAccent,
    fontWeight: THEME.weight.bold,
    fontSize: THEME.fonts.base,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
  },
  seeAll: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  community: {
    marginTop: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  postCard: {
    backgroundColor: COLORS.surface,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    marginTop: THEME.spacing.sm,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: THEME.spacing.xs,
  },
  feedRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  feedChip: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.gray800,
  },
  feedChipOn: {
    backgroundColor: COLORS.primary,
  },
  feedText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  feedTextOn: {
    color: COLORS.dark,
  },
  postAuthor: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  postActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thread: {
    marginTop: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  threadEmpty: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
  },
  threadError: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  commentBody: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  commentName: {
    color: COLORS.gray300,
    fontWeight: '600',
  },
  commentComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  commentInput: {
    flex: 1,
    backgroundColor: COLORS.gray900,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
    fontSize: THEME.fonts.sm,
  },
  commentSend: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
  },
  commentSendText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  postCaption: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    marginRight: THEME.spacing.sm,
  },
  receiptCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  draftCard: {
    borderColor: COLORS.warning,
  },
  draftBadge: {
    color: COLORS.warning,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
    marginLeft: THEME.spacing.sm,
  },
  discardButton: {
    alignSelf: 'flex-end',
    marginTop: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
  },
  discardText: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  receiptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  restaurantName: {
    flex: 1,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    color: COLORS.white,
  },
  value: {
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.lg,
  },
  receiptFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stats: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
  },
  date: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray500,
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
    paddingHorizontal: THEME.spacing.sm,
  },
  likeText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  likeTextOn: {
    color: COLORS.white,
  },
  likeCount: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  loader: {
    marginVertical: THEME.spacing.lg,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.xl,
  },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    marginTop: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  retryText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
