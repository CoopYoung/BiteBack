import { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  SafeAreaView,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchScopedDinerLeaderboard,
  fetchScopedRestaurantLeaderboard,
  subscribeToLeaderboard,
} from '@/lib/api';
import { coalesceAsync } from '@/lib/coalesce';
import { LeaderboardEntry, RestaurantLeaderboardEntry } from '@/types';
import { asNumber } from '@/lib/utils';
import { COLORS, THEME } from '@/constants/colors';
import { Icon } from '@/components/Icon';
import { EmptyState } from '@/components/EmptyState';
import { ListSkeleton } from '@/components/ListSkeleton';
import {
  LEADERBOARD_PAGE_SIZE,
  defaultLeaderboardScope,
  type LeaderboardBoard,
  type LeaderboardPeriod,
  type LeaderboardScope,
} from '@/lib/leaderboardScope';
import { formatBitterScore } from '@/lib/bitterScale';

const SCOPES: { id: LeaderboardScope; label: string }[] = [
  { id: 'global', label: 'Global' },
  { id: 'country', label: 'Country' },
  { id: 'city', label: 'City' },
];

export default function LeaderboardScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ scope?: string; board?: string; period?: string }>();
  const [dinerEntries, setDinerEntries] = useState<LeaderboardEntry[]>([]);
  const [restaurantEntries, setRestaurantEntries] = useState<RestaurantLeaderboardEntry[]>([]);
  const [viewerRank, setViewerRank] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<LeaderboardPeriod>(
    params.period === 'weekly' ? 'weekly' : 'alltime',
  );
  const [board, setBoard] = useState<LeaderboardBoard>(
    params.board === 'restaurants' ? 'restaurants' : 'diners',
  );
  const [scope, setScope] = useState<LeaderboardScope>(() => {
    if (params.scope === 'global' || params.scope === 'country' || params.scope === 'city') {
      return params.scope;
    }
    return defaultLeaderboardScope(user);
  });
  const dinerCount = useRef(0);
  const restaurantCount = useRef(0);
  dinerCount.current = dinerEntries.length;
  restaurantCount.current = restaurantEntries.length;

  const loadLeaderboard = useCallback(async (options?: { silent?: boolean; more?: boolean }) => {
    const more = options?.more === true;
    if (more) setIsLoadingMore(true);
    else if (!options?.silent) setIsLoading(true);
    setError(null);
    try {
      const offset = more
        ? (board === 'diners' ? dinerCount.current : restaurantCount.current)
        : 0;
      if (board === 'diners') {
        const data = await fetchScopedDinerLeaderboard({
          period,
          scope,
          limit: LEADERBOARD_PAGE_SIZE,
          offset,
          country: user?.country,
          city: user?.city,
        });
        setViewerRank(data.viewerRank);
        setDinerEntries((current) => (more ? [...current, ...data.entries] : data.entries));
        setHasMore(data.entries.length === LEADERBOARD_PAGE_SIZE);
      } else {
        const data = await fetchScopedRestaurantLeaderboard({
          period,
          scope,
          limit: LEADERBOARD_PAGE_SIZE,
          offset,
          country: user?.country,
          city: user?.city,
        });
        setViewerRank(null);
        setRestaurantEntries((current) => (more ? [...current, ...data] : data));
        setHasMore(data.length === LEADERBOARD_PAGE_SIZE);
      }
    } catch {
      setError(board === 'diners' ? 'Failed to load leaderboard' : 'Failed to load restaurant leaderboard');
    } finally {
      if (!options?.silent) setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, [board, period, scope, user?.city, user?.country]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  useEffect(() => {
    router.setParams({ scope, board, period });
  }, [board, period, router, scope]);

  useEffect(() => {
    let active = true;
    const reload = coalesceAsync(() => {
      if (!active) return Promise.resolve();
      return loadLeaderboard({ silent: true });
    });
    const unsubscribe = subscribeToLeaderboard(() => {
      reload();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadLeaderboard]);

  const getRankIcon = (rank: number) => {
    if (rank === 1) return <Icon name="trophy" size={20} color={COLORS.good} />;
    if (rank === 2) return <Icon name="medal" size={20} color={COLORS.gray400} />;
    if (rank === 3) return <Icon name="medal" size={20} color={COLORS.warning} />;
    return null;
  };

  const renderDiner = useCallback(
    ({ item }: { item: LeaderboardEntry }) => (
      <TouchableOpacity
        testID="leaderboard-entry"
        onPress={() => router.push({ pathname: '/(tabs)/diner', params: { userId: item.user.id } })}
        style={[
          styles.entry,
          user?.id === item.user.id && styles.entryHighlight,
        ]}
      >
        <View style={styles.rankContainer}>
          {getRankIcon(item.rank) || (
            <Text style={styles.rankNumber}>{item.rank}</Text>
          )}
        </View>

        <View style={styles.userInfo}>
          <Text testID="leaderboard-name" style={styles.username}>
            {item.user.display_name}
          </Text>
          <Text style={styles.stat}>
            {item.total_scans} scans
            {item.user.city ? `, ${item.user.city}` : ''}
          </Text>
        </View>

        <View style={styles.scoreContainer}>
          <Text style={styles.score}>{asNumber(item.best_score).toFixed(0)}</Text>
          <Text style={styles.scoreLabel}>cal/$</Text>
        </View>
      </TouchableOpacity>
    ),
    [router, user?.id]
  );

  const renderRestaurant = useCallback(
    ({ item }: { item: RestaurantLeaderboardEntry }) => (
      <TouchableOpacity
        testID="leaderboard-restaurant"
        onPress={() =>
          router.push({
            pathname: '/(tabs)/restaurant',
            params: { name: item.restaurantName, city: item.city },
          })
        }
        style={styles.entry}
      >
        <View style={styles.rankContainer}>
          {getRankIcon(item.rank) || (
            <Text style={styles.rankNumber}>{item.rank}</Text>
          )}
        </View>
        <View style={styles.userInfo}>
          <Text testID="leaderboard-restaurant-name" style={styles.username}>
            {item.restaurantName}
          </Text>
          <Text style={styles.stat}>
            {item.city}
            {item.sampleCount ? `, ${item.sampleCount} samples` : ''}
          </Text>
        </View>
        <View style={styles.scoreContainer}>
          <Text style={styles.score}>{formatBitterScore(item.score)}</Text>
          <Text style={styles.scoreLabel}>Bitter Scale</Text>
        </View>
      </TouchableOpacity>
    ),
    [router]
  );

  const emptyCopy = () => {
    if (scope === 'city' && !user?.city) return 'Set your city on Profile to see this board';
    if (scope === 'country' && !user?.country) return 'Set your country on Profile to see this board';
    if (board === 'restaurants') return 'No restaurants on this board yet';
    if (scope === 'city') return 'No users in your city yet';
    if (scope === 'country') return 'No users in your country yet';
    return 'No leaderboard data yet';
  };

  const renderEmpty = () => {
    if (isLoading) {
      return <ListSkeleton testID="leaderboard-skeleton" accessibilityLabel="Loading leaderboard" />;
    }
    if (error) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity onPress={() => loadLeaderboard()} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    const needsCity = scope === 'city' && !user?.city;
    const needsCountry = scope === 'country' && !user?.country;
    return (
      <EmptyState
        testID="leaderboard-empty"
        icon={<Icon name="trophy" size={32} color={COLORS.gray300} />}
        title={needsCity || needsCountry ? 'Set your place' : 'No entries yet'}
        body={emptyCopy()}
        ctaLabel={needsCity || needsCountry ? 'Open Profile' : 'Scan a receipt'}
        onCtaPress={() =>
          router.push(needsCity || needsCountry ? '/(tabs)/profile' : '/(tabs)/scan')
        }
      />
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Leaderboard</Text>
        <View style={styles.filterContainer}>
          {SCOPES.map((item) => (
            <TouchableOpacity
              key={item.id}
              testID={`leaderboard-scope-${item.id}`}
              style={[styles.filterButton, scope === item.id && styles.filterActive]}
              onPress={() => setScope(item.id)}
            >
              <Text style={[styles.filterText, scope === item.id && styles.filterTextActive]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.filterContainer}>
          <TouchableOpacity
            testID="leaderboard-board-diners"
            style={[styles.filterButton, board === 'diners' && styles.filterActive]}
            onPress={() => setBoard('diners')}
          >
            <Text style={[styles.filterText, board === 'diners' && styles.filterTextActive]}>Diners</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="leaderboard-board-restaurants"
            style={[styles.filterButton, board === 'restaurants' && styles.filterActive]}
            onPress={() => setBoard('restaurants')}
          >
            <Text style={[styles.filterText, board === 'restaurants' && styles.filterTextActive]}>
              Restaurants
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.filterContainer}>
          <TouchableOpacity
            testID="leaderboard-period-weekly"
            style={[styles.filterButton, period === 'weekly' && styles.filterActive]}
            onPress={() => setPeriod('weekly')}
          >
            <Text style={[styles.filterText, period === 'weekly' && styles.filterTextActive]}>Weekly</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="leaderboard-period-alltime"
            style={[styles.filterButton, period === 'alltime' && styles.filterActive]}
            onPress={() => setPeriod('alltime')}
          >
            <Text style={[styles.filterText, period === 'alltime' && styles.filterTextActive]}>All Time</Text>
          </TouchableOpacity>
        </View>
        {board === 'diners' && viewerRank != null ? (
          <Text testID="leaderboard-own-rank" style={styles.ownRank}>
            Your rank: {viewerRank}
          </Text>
        ) : null}
      </View>

      {board === 'diners' ? (
        <FlatList
          data={dinerEntries}
          renderItem={renderDiner}
          keyExtractor={(item) => item.user.id}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={styles.listContent}
          style={styles.list}
          onEndReached={() => {
            if (!isLoading && !isLoadingMore && hasMore) void loadLeaderboard({ more: true, silent: true });
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            isLoadingMore ? <ActivityIndicator color={COLORS.white} style={styles.loader} /> : null
          }
        />
      ) : (
        <FlatList
          data={restaurantEntries}
          renderItem={renderRestaurant}
          keyExtractor={(item) => `${item.restaurantKey}|${item.cityKey}`}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={styles.listContent}
          style={styles.list}
          onEndReached={() => {
            if (!isLoading && !isLoadingMore && hasMore) void loadLeaderboard({ more: true, silent: true });
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            isLoadingMore ? <ActivityIndicator color={COLORS.white} style={styles.loader} /> : null
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.gray800,
    gap: THEME.spacing.sm,
  },
  title: {
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
    marginBottom: THEME.spacing.sm,
  },
  filterContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  filterButton: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: COLORS.gray700,
  },
  filterActive: {
    backgroundColor: COLORS.surfaceOverlay,
    borderColor: COLORS.gray500,
  },
  filterText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  filterTextActive: {
    color: COLORS.white,
  },
  ownRank: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  list: {
    flex: 1,
  },
  listContent: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.gray800,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    gap: THEME.spacing.md,
  },
  entryHighlight: {
    backgroundColor: COLORS.gray700,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  rankContainer: {
    width: 40,
    alignItems: 'center',
  },
  rankNumber: {
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
    color: COLORS.link,
  },
  userInfo: {
    flex: 1,
  },
  username: {
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    color: COLORS.white,
  },
  stat: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
    marginTop: THEME.spacing.xs,
  },
  scoreContainer: {
    alignItems: 'flex-end',
  },
  score: {
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
    color: COLORS.link,
  },
  scoreLabel: {
    fontSize: THEME.fonts.xs,
    color: COLORS.gray400,
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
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
