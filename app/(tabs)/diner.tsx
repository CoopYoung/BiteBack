import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchDinerPosts,
  fetchDinerProfile,
  fetchFollowCounts,
  fetchFollowing,
  fetchMyBlocks,
  setFollow,
  setUserBlock,
  submitContentReport,
  timeIdCursorFrom,
  type TimeIdCursor,
} from '@/lib/api';
import { Button } from '@/components/Button';
import { HiddenBadge } from '@/components/HiddenBadge';
import { ReportSheet } from '@/components/ReportSheet';
import { showAlert } from '@/lib/alert';
import { isHidden } from '@/lib/moderation';
import { writeFailureMessage } from '@/lib/writeErrors';
import { asNumber, formatDate, getScoreColor } from '@/lib/utils';
import type { ContentReportReason, DinerProfile, FollowCounts, Post } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

function routeParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? '';
}

function sharedScore(value: Post['calories_per_dollar']): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export default function DinerScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userId = routeParam(useLocalSearchParams<{ userId?: string }>().userId);

  const [profile, setProfile] = useState<DinerProfile | null>(null);
  const [counts, setCounts] = useState<FollowCounts>({ followers: 0, following: 0 });
  const [posts, setPosts] = useState<Post[]>([]);
  const [following, setFollowing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef<TimeIdCursor | null>(null);
  const POST_PAGE = 20;

  const load = useCallback(async () => {
    if (!userId) {
      setError('Diner not found');
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const [nextProfile, nextCounts, nextPosts, mine, blocks] = await Promise.all([
        fetchDinerProfile(userId),
        fetchFollowCounts(userId),
        fetchDinerPosts(userId, POST_PAGE),
        user?.id ? fetchFollowing(user.id) : Promise.resolve([]),
        user?.id ? fetchMyBlocks(user.id) : Promise.resolve([]),
      ]);
      setProfile(nextProfile);
      setCounts(nextCounts);
      setPosts(nextPosts);
      setHasMore(nextPosts.length === POST_PAGE);
      const last = nextPosts[nextPosts.length - 1];
      cursorRef.current = last ? timeIdCursorFrom(last) : null;
      setFollowing(mine.includes(userId));
      setBlocked(blocks.includes(userId));
    } catch {
      setError('Could not load this diner');
    } finally {
      setIsLoading(false);
    }
  }, [user?.id, userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const handleFollow = () => {
    if (!user?.id || !userId || user.id === userId) return;
    const next = !following;
    void (async () => {
      try {
        await setFollow(user.id, userId, next);
        setFollowing(next);
        setCounts(await fetchFollowCounts(userId));
      } catch (err) {
        showAlert('Error', writeFailureMessage(err, 'Could not update this follow'));
      }
    })();
  };

  const handleBlock = () => {
    if (!user?.id || !userId || user.id === userId) return;
    const next = !blocked;
    void (async () => {
      try {
        await setUserBlock(user.id, userId, next);
        setBlocked(next);
        if (next) setPosts([]);
        else await load();
      } catch {
        showAlert('Error', 'Could not update this block');
      }
    })();
  };

  const handleReportSubmit = (reason: ContentReportReason, note: string) => {
    if (!user?.id || !userId) return;
    setReportOpen(false);
    showAlert('Submit report', 'Send this report for review?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        onPress: () => {
          void (async () => {
            try {
              await submitContentReport({
                reporterId: user.id,
                targetType: 'user',
                targetId: userId,
                reason,
                note,
              });
              showAlert('Report sent', 'Thanks. We will review this.');
            } catch (err) {
              showAlert('Error', writeFailureMessage(err, 'Could not send this report'));
            }
          })();
        },
      },
    ]);
  };

  const renderPost = ({ item }: { item: Post }) => {
    const score = sharedScore(item.calories_per_dollar);
    return (
      <View style={styles.post}>
        <Text style={styles.caption}>{item.caption || 'Shared a score'}</Text>
        {isHidden(item.hidden_at) ? <HiddenBadge testID="diner-post-hidden" /> : null}
        {isHidden(item.hidden_at) && item.user_id === user?.id ? (
          <TouchableOpacity
            testID="diner-post-appeal"
            accessibilityRole="button"
            accessibilityLabel="Appeal hidden post"
            style={styles.touch}
            onPress={() =>
              router.push({
                pathname: '/(tabs)/appeal',
                params: { targetType: 'post', targetId: item.id },
              })
            }
          >
            <Text style={styles.date}>Appeal</Text>
          </TouchableOpacity>
        ) : null}
        {item.user_id && item.user_id !== user?.id ? (
          <TouchableOpacity
            testID="diner-post-report"
            accessibilityRole="button"
            accessibilityLabel="Report post"
            style={styles.touch}
            onPress={() => setReportPost(item)}
          >
            <Text style={styles.date}>Report</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.postFooter}>
          <Text style={styles.date}>{formatDate(item.created_at)}</Text>
          {score == null ? null : (
            <Text testID="diner-post-score" style={[styles.score, { color: getScoreColor(score) }]}>
              {score.toFixed(0)} cal/$
            </Text>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title="Diner" onBack={() => router.back()} backTestID="diner-back" />
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.white} style={styles.loader} />
      ) : error || !profile ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error ?? 'Diner not found'}</Text>
          <TouchableOpacity
            testID="diner-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry loading diner"
            onPress={() => void load()}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          testID="diner-posts"
          data={posts}
          keyExtractor={(item) => item.id}
          renderItem={renderPost}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text testID="diner-name" style={styles.name}>
                {profile.display_name}
              </Text>
              {profile.city ? (
                <Text testID="diner-city" style={styles.city}>
                  {profile.city}
                </Text>
              ) : null}
              {isHidden(profile.hidden_at) ? <HiddenBadge testID="diner-hidden" /> : null}
              <View style={styles.stats}>
                <View style={styles.stat}>
                  <Text
                    testID="diner-score"
                    style={[styles.statValue, { color: getScoreColor(asNumber(profile.best_value_score)) }]}
                  >
                    {asNumber(profile.best_value_score).toFixed(0)}
                  </Text>
                  <Text style={styles.statLabel}>Best cal/$</Text>
                </View>
                <View style={styles.stat}>
                  <Text testID="diner-scans" style={styles.statValue}>
                    {profile.total_scans}
                  </Text>
                  <Text style={styles.statLabel}>Scans</Text>
                </View>
              </View>
              <Text testID="diner-follows" style={styles.followLine}>
                {counts.followers} followers, {counts.following} following
              </Text>
              {user?.id && user.id !== profile.id ? (
                <View style={styles.dinerActions}>
                  <Button
                    testID="diner-follow"
                    title={following ? 'Following' : 'Follow'}
                    onPress={handleFollow}
                    style={styles.followButton}
                  />
                  <TouchableOpacity
                    testID="diner-block"
                    accessibilityRole="button"
                    accessibilityLabel={blocked ? 'Unblock diner' : 'Block diner'}
                    onPress={handleBlock}
                    style={styles.quietAction}
                  >
                    <Text style={styles.quietActionText}>{blocked ? 'Unblock' : 'Block'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="diner-report"
                    accessibilityRole="button"
                    accessibilityLabel="Report diner"
                    onPress={() => setReportOpen(true)}
                    style={styles.quietAction}
                  >
                    <Text style={styles.reportText}>Report</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <Text style={styles.section}>Shared scores</Text>
            </View>
          }
          ListEmptyComponent={<Text style={styles.emptyText}>No shared scores yet</Text>}
          onEndReached={() => {
            if (!userId || !hasMore || isLoading || isLoadingMore) return;
            setIsLoadingMore(true);
            void fetchDinerPosts(userId, POST_PAGE, cursorRef.current)
              .then((page) => {
                setPosts((current) => {
                  const next = [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))];
                  const last = next[next.length - 1];
                  cursorRef.current = last ? timeIdCursorFrom(last) : cursorRef.current;
                  return next;
                });
                setHasMore(page.length === POST_PAGE);
              })
              .catch(() => {
                setError('Could not load this diner');
              })
              .finally(() => {
                setIsLoadingMore(false);
              });
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator color={COLORS.white} />
            ) : hasMore ? (
              <Text style={styles.emptyText}>Load more scores</Text>
            ) : posts.length > 0 ? (
              <Text testID="diner-posts-end" style={styles.emptyText}>
                No more scores
              </Text>
            ) : null
          }
        />
      )}
      <ReportSheet
        visible={reportOpen}
        title="Report this diner"
        onCancel={() => setReportOpen(false)}
        onSubmit={handleReportSubmit}
      />
      <ReportSheet
        visible={reportPost != null}
        title="Report this post"
        onCancel={() => setReportPost(null)}
        onSubmit={(reason: ContentReportReason, note: string) => {
          if (!user?.id || !reportPost) return;
          const target = reportPost;
          setReportPost(null);
          showAlert('Submit report', 'Send this report for review?', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Report',
              onPress: () => {
                void (async () => {
                  try {
                    await submitContentReport({
                      reporterId: user.id,
                      targetType: 'post',
                      targetId: target.id,
                      reason,
                      note,
                    });
                    showAlert('Report sent', 'Thanks. We will review this.');
                  } catch (err) {
                    showAlert('Error', writeFailureMessage(err, 'Could not send this report'));
                  }
                })();
              },
            },
          ]);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: {
    padding: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  header: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.md,
    gap: THEME.spacing.md,
  },
  name: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  city: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  stats: {
    flexDirection: 'row',
    gap: THEME.spacing.lg,
  },
  stat: {
    gap: THEME.spacing.xs,
  },
  statValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  statLabel: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
  },
  followLine: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
  dinerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  followButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  quietAction: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
  },
  quietActionText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  reportText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  touch: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  section: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
    marginTop: THEME.spacing.sm,
  },
  post: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  caption: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  postFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  date: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
  },
  score: {
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  empty: {
    alignItems: 'center',
    padding: THEME.spacing.xl,
    gap: THEME.spacing.md,
  },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retry: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  retryText: {
    color: COLORS.link,
    fontWeight: '600',
  },
});
