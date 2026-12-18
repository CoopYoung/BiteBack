import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteOwnReceipt,
  fetchMyPostLikes,
  fetchRecentReceipts,
  fetchRecentPosts,
  setPostLike,
  subscribeToPosts,
  subscribeToUserReceipts,
} from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { coalesceAsync } from '@/lib/coalesce';
import { isUnfinishedDraft } from '@/lib/drafts';
import { getScoreColor, formatCurrency, formatDate, asNumber } from '@/lib/utils';
import { Post, Receipt } from '@/types';
import { COLORS, THEME } from '@/constants/colors';
import { Camera } from 'lucide-react-native';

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
  const { user, refreshUser } = useAuth();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const pendingLikes = useRef(new Set<string>());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);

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

  const loadPosts = useCallback(async () => {
    setPostError(null);
    try {
      setPosts(await fetchRecentPosts(5));
    } catch (err) {
      setPostError('Could not load community scores');
    }
  }, []);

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
    }, [loadLikes, loadReceipts, loadPosts])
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
        } catch {
          showAlert('Error', 'Could not update this like');
        } finally {
          pendingLikes.current.delete(item.id);
        }
      })();
    },
    [likedIds, loadLikes, loadPosts, user?.id]
  );

  const renderPost = useCallback(
    ({ item }: { item: Post }) => {
      const score = sharedScore(item.calories_per_dollar);
      const liked = likedIds.has(item.id);
      return (
        <View style={styles.postCard}>
          <View style={styles.receiptHeader}>
            <Text style={styles.postCaption}>{item.caption || 'Shared a score'}</Text>
            {score == null ? null : (
              <Text
                testID="home-post-score"
                style={[styles.value, { color: getScoreColor(score) }]}
              >
                {score.toFixed(0)} cals/$
              </Text>
            )}
          </View>
          <View style={styles.receiptFooter}>
            <Text style={styles.date}>{formatDate(item.created_at)}</Text>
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
          </View>
        </View>
      );
    },
    [handleLike, likedIds]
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
              void (async () => {
                try {
                  await deleteOwnReceipt(receiptId);
                  await loadReceipts();
                } catch {
                  showAlert('Error', 'Could not discard this scan');
                }
              })();
            },
          },
        ]
      );
    },
    [loadReceipts]
  );

  const renderReceiptItem = useCallback(
    ({ item }: { item: Receipt }) => {
      const unfinished = isUnfinishedDraft(item);
      return (
        <View style={[styles.receiptCard, unfinished && styles.draftCard]}>
          <TouchableOpacity
            testID="home-receipt-card"
            onPress={() => handleReceiptPress(item.id)}
            activeOpacity={0.7}
          >
            <View style={styles.receiptHeader}>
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
                  {asNumber(item.calories_per_dollar).toFixed(0)} cals/$
                </Text>
              )}
            </View>
            <View style={styles.receiptFooter}>
              <Text style={styles.stats}>
                {unfinished
                  ? 'Finish or discard this scan'
                  : `${item.total_calories} cal · ${formatCurrency(item.total)}`}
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
      );
    },
    [handleDiscard, handleReceiptPress]
  );

  const keyExtractor = useCallback((item: Receipt) => item.id, []);

  const renderListHeader = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.welcome}>Welcome back,</Text>
        <Text testID="home-username" style={styles.username}>
          {user?.display_name || 'Friend'}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.scanButton}
        onPress={() => router.push('/(tabs)/scan')}
      >
        <Camera size={24} color={COLORS.dark} />
        <Text style={styles.scanButtonText}>Start Scanning</Text>
      </TouchableOpacity>

      <View style={styles.statsContainer}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{user?.total_scans || 0}</Text>
          <Text style={styles.statLabel}>Scans</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{asNumber(user?.best_value_score).toFixed(0)}</Text>
          <Text style={styles.statLabel}>Best Score</Text>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Recent Scans</Text>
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
      return <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />;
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
      <View style={styles.emptyState}>
        <Text style={styles.emptyText}>No scans yet. Start with your first meal!</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={receipts}
        renderItem={renderReceiptItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={renderListHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={
          <View style={styles.community}>
            <Text style={styles.sectionTitle}>Community</Text>
            {postError ? <Text style={styles.emptyText}>{postError}</Text> : null}
            <FlatList
              data={posts}
              renderItem={renderPost}
              keyExtractor={(item) => item.id}
              scrollEnabled={false}
              ListEmptyComponent={
                postError ? null : <Text style={styles.emptyText}>No shared scores yet</Text>
              }
            />
          </View>
        }
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  header: {
    marginBottom: THEME.spacing.lg,
  },
  welcome: {
    fontSize: THEME.fonts.lg,
    color: COLORS.gray400,
    marginBottom: THEME.spacing.sm,
  },
  username: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  scanButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  scanButtonText: {
    color: COLORS.dark,
    fontWeight: 'bold',
    fontSize: THEME.fonts.lg,
  },
  statsContainer: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
  },
  stat: {
    flex: 1,
    backgroundColor: COLORS.gray800,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
  },
  statValue: {
    fontSize: THEME.fonts.xxl,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  statLabel: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
    marginTop: THEME.spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: THEME.fonts.xl,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  seeAll: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  community: {
    marginTop: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  postCard: {
    backgroundColor: COLORS.gray800,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    marginTop: THEME.spacing.sm,
  },
  postCaption: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    marginRight: THEME.spacing.sm,
  },
  receiptCard: {
    backgroundColor: COLORS.gray800,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  draftCard: {
    borderLeftColor: COLORS.warning,
  },
  draftBadge: {
    color: COLORS.warning,
    fontWeight: 'bold',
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
    marginBottom: THEME.spacing.sm,
  },
  restaurantName: {
    flex: 1,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    color: COLORS.white,
  },
  value: {
    fontWeight: 'bold',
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
    color: COLORS.primary,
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
    borderColor: COLORS.primary,
  },
  retryText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
