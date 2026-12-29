import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  SafeAreaView,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { fetchCityBitterScores, fetchRestaurantSpots } from '@/lib/api';
import { BitterScaleBadge } from '@/components/BitterScaleBadge';
import { restaurantKey, cityKey } from '@/lib/restaurantKeys';
import type { BitterScore } from '@/lib/bitterScale';
import {
  nearbyRestaurantSpots,
  restaurantSpotKey,
  type RestaurantSpot,
} from '@/lib/restaurants';
import { RestaurantMap } from '@/components/RestaurantMap';
import { getScoreColor, getScoreLabel } from '@/lib/utils';
import { COLORS, THEME } from '@/constants/colors';

export default function MapScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [spots, setSpots] = useState<RestaurantSpot[]>([]);
  const [bitterScores, setBitterScores] = useState<BitterScore[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSpots = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [nextSpots, nextScores] = await Promise.all([
        fetchRestaurantSpots({ city: user?.city }),
        fetchCityBitterScores(user?.city).catch(() => [] as BitterScore[]),
      ]);
      setSpots(nextSpots);
      setBitterScores(nextScores);
    } catch {
      setError('Could not load restaurants');
    } finally {
      setIsLoading(false);
    }
  }, [user?.city]);

  useEffect(() => {
    void loadSpots();
  }, [loadSpots]);

  const nearby = nearbyRestaurantSpots(spots, user?.city);
  const cityLabel = user?.city?.trim() ? user.city : 'All cities';

  const openRestaurant = useCallback(
    (spot: RestaurantSpot) => {
      router.push({
        pathname: '/(tabs)/restaurant',
        params: { name: spot.restaurantName, city: spot.city },
      });
    },
    [router],
  );

  const renderSpot = useCallback(({ item }: { item: RestaurantSpot }) => {
    const scoreColor = getScoreColor(item.bestScore);
    const bitter =
      bitterScores.find(
        (row) =>
          row.restaurantKey === restaurantKey(item.restaurantName) &&
          row.cityKey === cityKey(item.city),
      ) ?? null;
    return (
      <TouchableOpacity
        testID="restaurant-spot"
        style={styles.card}
        onPress={() => openRestaurant(item)}
      >
        <View style={[styles.bar, { backgroundColor: scoreColor }]} />
        <View style={styles.copy}>
          <Text testID="restaurant-spot-name" style={styles.name}>
            {item.restaurantName}
          </Text>
          <Text style={styles.meta}>
            {item.city || 'City not set'} · {getScoreLabel(item.bestScore)}
          </Text>
          <BitterScaleBadge score={bitter} testID="map-bitter-scale" compact />
        </View>
        <Text style={[styles.score, { color: scoreColor }]}>{item.bestScore.toFixed(0)}</Text>
      </TouchableOpacity>
    );
  }, [bitterScores, openRestaurant]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.centered} />
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <Text style={styles.error}>{error}</Text>
          <TouchableOpacity testID="map-retry" onPress={loadSpots} style={styles.retry}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Nearby value</Text>
        <Text testID="map-city" style={styles.subtitle}>
          {cityLabel}
        </Text>
      </View>
      <RestaurantMap spots={nearby} />
      {nearby.length === 0 ? (
        <Text testID="map-empty" style={styles.empty}>
          {user?.city?.trim()
            ? `No restaurants in ${user.city} yet.`
            : 'No restaurant scores yet.'}
        </Text>
      ) : (
        <FlatList
          data={nearby}
          keyExtractor={restaurantSpotKey}
          renderItem={renderSpot}
          contentContainerStyle={styles.list}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
    paddingHorizontal: THEME.spacing.md,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    paddingTop: THEME.spacing.lg,
    marginBottom: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.xs,
  },
  list: {
    paddingBottom: THEME.spacing.xl,
    gap: THEME.spacing.sm,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  bar: {
    width: THEME.spacing.sm,
    height: THEME.spacing.xl,
    borderRadius: THEME.borderRadius.sm,
  },
  copy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  name: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  score: {
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.lg,
  },
  error: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginBottom: THEME.spacing.md,
  },
  retry: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  retryText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
