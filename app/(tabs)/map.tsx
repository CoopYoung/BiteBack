import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { fetchCityBitterScores, fetchNearbyRestaurants, fetchRestaurantSpots } from '@/lib/api';
import type { NearbyRestaurant } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListSkeleton } from '@/components/ListSkeleton';
import { Screen } from '@/components/Screen';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { LocationRationale } from '@/components/LocationRationale';
import { restaurantKey, cityKey } from '@/lib/restaurantKeys';
import { bitterBandColor, formatBitterScore, type BitterScore } from '@/lib/bitterScale';
import {
  nearbyRestaurantSpots,
  restaurantSpotKey,
  type RestaurantSpot,
} from '@/lib/restaurants';
import { RestaurantMap } from '@/components/RestaurantMap';
import { formatCaloriesPerDollar } from '@/lib/utils';
import { formatDistanceKm } from '@/lib/location';
import { useForegroundLocation } from '@/hooks/useForegroundLocation';
import { COLORS, THEME } from '@/constants/colors';

interface MapListItem extends RestaurantSpot {
  score?: number | null;
  distanceKm?: number | null;
  signal?: 'go' | 'avoid' | null;
  hideCalories?: boolean;
}

export default function MapScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const location = useForegroundLocation();
  const [spots, setSpots] = useState<RestaurantSpot[]>([]);
  const [nearbyRows, setNearbyRows] = useState<NearbyRestaurant[]>([]);
  const [bitterScores, setBitterScores] = useState<BitterScore[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRequest = useRef(0);
  const cityLabel = location.location?.city?.trim()
    || user?.city?.trim()
    || 'All cities';

  const liveLocation = location.location;
  const loadSpots = useCallback(async () => {
    const request = ++loadRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const live = liveLocation;
      const savedCity = user?.city;
      const rows = live
        ? await fetchNearbyRestaurants(live.latitude, live.longitude)
        : [];
      const city =
        rows.length > 0 ? live?.city?.trim() || savedCity : savedCity;
      const [nextSpots, nextScores] = await Promise.all([
        fetchRestaurantSpots({ city }),
        fetchCityBitterScores(city).catch(() => [] as BitterScore[]),
      ]);
      if (request !== loadRequest.current) return;
      setSpots(nextSpots);
      setBitterScores(nextScores);
      setNearbyRows(rows);
    } catch {
      if (request === loadRequest.current) {
        setError(
          'Could not load restaurants. Check your connection and try again.',
        );
      }
    } finally {
      if (request === loadRequest.current) setIsLoading(false);
    }
  }, [liveLocation, user?.city]);

  useFocusEffect(
    useCallback(() => {
      void location.begin(false);
    }, [location.begin]),
  );

  useEffect(() => {
    void loadSpots();
  }, [loadSpots]);

  const nearby = useMemo((): MapListItem[] => {
    if (nearbyRows.length > 0) {
      return nearbyRows.map((row) => {
        const match = spots.find(
          (spot) =>
            restaurantKey(spot.restaurantName) ===
              restaurantKey(row.restaurantName) &&
            cityKey(spot.city) === cityKey(row.city),
        );
        return {
          restaurantName: row.restaurantName,
          city: row.city,
          latitude: row.latitude,
          longitude: row.longitude,
          bestScore: match?.bestScore ?? 0,
          hideCalories: !match,
          scanCount: row.sampleCount,
          score: row.score,
          distanceKm: row.distanceKm,
          signal: row.signal,
        };
      });
    }
    return nearbyRestaurantSpots(spots, user?.city).map((spot) => {
      const bitter =
        bitterScores.find(
          (row) =>
            row.restaurantKey === restaurantKey(spot.restaurantName) &&
            row.cityKey === cityKey(spot.city),
        ) ?? null;
      return { ...spot, score: bitter?.score ?? null };
    });
  }, [bitterScores, nearbyRows, spots, user?.city]);

  const openRestaurant = useCallback(
    (spot: RestaurantSpot) => {
      router.push({
        pathname: '/(tabs)/restaurant',
        params: { name: spot.restaurantName, city: spot.city },
      });
    },
    [router],
  );

  const renderSpot = useCallback(({ item }: { item: MapListItem }) => {
    const bitter =
      bitterScores.find(
        (row) =>
          row.restaurantKey === restaurantKey(item.restaurantName) &&
          row.cityKey === cityKey(item.city),
      ) ?? null;
    const score = item.score ?? bitter?.score ?? null;
    return (
      <TouchableOpacity
        testID="restaurant-spot"
        style={styles.card}
        onPress={() => openRestaurant(item)}
        accessibilityRole="button"
        accessibilityLabel={
        item.hideCalories
          ? item.restaurantName
          : `${item.restaurantName}, ${formatCaloriesPerDollar(item.bestScore)}`
        }
      >
        <View style={styles.copy}>
          <Text testID="restaurant-spot-name" style={styles.name}>
            {item.restaurantName}
          </Text>
          <Text style={styles.meta}>
            {item.city || 'City not set'}
            {item.distanceKm != null ? ` · ${formatDistanceKm(item.distanceKm)}` : ''}
            {item.signal === 'go' ? ' · Go' : ''}
            {item.signal === 'avoid' ? ' · Avoid' : ''}
          </Text>
            {item.hideCalories ? null : (
              <Text style={styles.metric}>
              {formatCaloriesPerDollar(item.bestScore)}
            </Text>
          )}
        {score != null ? (
          <Text testID="map-bitter-scale" style={[styles.metric, { color: bitterBandColor(score) }]}>
              {formatBitterScore(score)} {bitter?.bandLabel ?? ''}
            </Text>
          ) : bitter ? (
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
        loading={isLoading && spots.length === 0 && nearbyRows.length === 0}
        skeleton={<ListSkeleton testID="map-skeleton" accessibilityLabel="Loading restaurants" />}
        style={styles.flex}
      >
      <View style={styles.header}>
        <Text style={styles.title}>Nearby restaurants</Text>
        <Text testID="map-city" style={styles.subtitle}>
            {nearbyRows.length > 0
              ? cityLabel
            : user?.city?.trim() || 'All cities'}
      </Text>
    </View>
      <LocationRationale
        phase={location.phase}
        cityLabel={user?.city?.trim() || 'your chosen city'}
        onContinue={() => { void location.confirmRationale(); }}
        onDismiss={location.dismissRationale}
        onOpenSettings={() => { void location.openSettings(); }}
      />
      <RestaurantMap
        spots={nearby}
          userLatitude={
          nearbyRows.length > 0 || !user?.city?.trim()
            ? location.location?.latitude
            : null
        }
        userLongitude={
          nearbyRows.length > 0 || !user?.city?.trim()
            ? location.location?.longitude
            : null
          }
        onPressSpot={openRestaurant}
      />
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
