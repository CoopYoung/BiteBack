import { useState, useCallback, useEffect } from 'react';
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
import { fetchRecentReceipts, fetchRecentPosts } from '@/lib/api';
import { coalesceAsync } from '@/lib/coalesce';
import { subscribeToPosts, subscribeToUserReceipts } from '@/lib/services/realtime';
import { getScoreColor, formatCurrency, formatDate, asNumber } from '@/lib/utils';
import { Post, Receipt } from '@/types';
import { COLORS, THEME } from '@/constants/colors';
import { Camera } from 'lucide-react-native';

export default function HomeScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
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

  useFocusEffect(
    useCallback(() => {
      void loadReceipts();
      void loadPosts();
    }, [loadReceipts, loadPosts])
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
      return loadPosts();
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
  }, [user?.id, loadReceipts, loadPosts, refreshUser]);

  const renderPost = useCallback(
    ({ item }: { item: Post }) => (
      <View style={styles.postCard}>
        <Text style={styles.postCaption}>{item.caption || 'Shared a score'}</Text>
        <Text style={styles.date}>{formatDate(item.created_at)}</Text>
      </View>
    ),
    []
  );

  const handleReceiptPress = useCallback(
    (receiptId: string) => {
      router.push({ pathname: '/(tabs)/results', params: { receiptId } });
    },
    [router]
  );

  const renderReceiptItem = useCallback(
    ({ item }: { item: Receipt }) => (
      <TouchableOpacity
        testID="home-receipt-card"
        style={styles.receiptCard}
        onPress={() => handleReceiptPress(item.id)}
        activeOpacity={0.7}
      >
        <View style={styles.receiptHeader}>
          <Text testID="home-receipt-name" style={styles.restaurantName}>
            {item.restaurant_name}
          </Text>
          <Text
            style={[
              styles.value,
              { color: getScoreColor(item.calories_per_dollar ?? 0) },
            ]}
          >
            {asNumber(item.calories_per_dollar).toFixed(0)} cals/$
          </Text>
        </View>
        <View style={styles.receiptFooter}>
          <Text style={styles.stats}>
            {item.total_calories} cal · {formatCurrency(item.total)}
          </Text>
          <Text style={styles.date}>{formatDate(item.created_at)}</Text>
        </View>
      </TouchableOpacity>
    ),
    [handleReceiptPress]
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

      <Text style={styles.sectionTitle}>Recent Scans</Text>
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
  sectionTitle: {
    fontSize: THEME.fonts.xl,
    fontWeight: 'bold',
    color: COLORS.white,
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
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  receiptCard: {
    backgroundColor: COLORS.gray800,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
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
