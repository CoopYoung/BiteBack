import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { fetchCityBitterScores, fetchRestaurantSpots } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListSkeleton } from '@/components/ListSkeleton';
import { Screen } from '@/components/Screen';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { restaurantKey, cityKey } from '@/lib/restaurantKeys';
import { bitterBandColor, type BitterScore } from '@/lib/bitterScale';
import {
  nearbyRestaurantSpots,
  restaurantSpotKey,
  type RestaurantSpot,
} from '@/lib/restaurants';
import { RestaurantMap } from '@/components/RestaurantMap';
import { formatCaloriesPerDollar } from '@/lib/utils';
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
      setError('Could not load restaurants. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, [user?.city]);

  useEffect(() => {
    void loadSpots();
  }, [loadSpots]);

  const nearby = useMemo(() => nearbyRestaurantSpots(spots, user?.city), [spots, user?.city]);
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
        accessibilityRole="button"
        accessibilityLabel={`${item.restaurantName}, ${formatCaloriesPerDollar(item.bestScore)}`}
      >
        <View style={styles.copy}>
          <Text testID="restaurant-spot-name" style={styles.name}>
            {item.restaurantName}
          </Text>
          <Text style={styles.meta}>
            {item.city || 'City not set'}
          </Text>
          <Text style={styles.metric}>{formatCaloriesPerDollar(item.bestScore)}</Text>
          {bitter ? (
            <Text testID="map-bitter-scale" style={[styles.metric, { color: bitterBandColor(bitter.score) }]}>
              {Math.round(bitter.score)} {bitter.bandLabel}
            </Text>
          ) : null}
        </View>
        <Icon name="chevron" size={20} color={COLORS.gray400} />
      </TouchableOpacity>
    );
  }, [bitterScores, openRestaurant]);

  if (error && !isLoading) {
    return (
      <Screen>
        <EmptyState
          testID="map-error"
          icon={<Icon name="map" size={32} color={COLORS.gray300} />}
          title="Restaurants did not load"
          body={error}
          ctaLabel="Retry"
          ctaTestID="map-retry"
          onCtaPress={() => { void loadSpots(); }}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <SkeletonCrossfade
        loading={isLoading && spots.length === 0}
        skeleton={<ListSkeleton testID="map-skeleton" accessibilityLabel="Loading restaurants" />}
        style={styles.flex}
      >
      <View style={styles.header}>
        <Text style={styles.title}>Nearby restaurants</Text>
        <Text testID="map-city" style={styles.subtitle}>
          {cityLabel}
        </Text>
      </View>
      <RestaurantMap spots={nearby} />
      {nearby.length === 0 ? (
        <EmptyState
          testID="map-empty"
          icon={<Icon name="map" size={32} color={COLORS.gray300} />}
          title="No restaurants yet"
          body={
            user?.city?.trim()
              ? `Save a scored receipt in ${user.city} to see restaurants here.`
              : 'Save a scored receipt to see restaurants here.'
          }
        />
      ) : (
        <FlatList
          data={nearby}
          keyExtractor={restaurantSpotKey}
          renderItem={renderSpot}
          contentContainerStyle={styles.list}
        />
      )}
      </SkeletonCrossfade>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
    paddingTop: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
  },
  subtitle: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.xs,
  },
  list: {
    paddingBottom: THEME.spacing.xl,
    gap: THEME.spacing.md,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    minHeight: THEME.minTouch,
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
  metric: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontVariant: ['tabular-nums'],
  },
});
