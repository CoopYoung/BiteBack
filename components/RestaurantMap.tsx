import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { bitterBandColor, formatBitterScore } from '@/lib/bitterScale';
import { pinnedRestaurantSpots, restaurantSpotKey, type RestaurantSpot } from '@/lib/restaurants';
import { COLORS, THEME } from '@/constants/colors';
import { useReduceMotion } from '@/lib/motion';

export interface MapPinSpot extends RestaurantSpot {
  score?: number | null;
}

interface RestaurantMapProps {
  spots: MapPinSpot[];
  userLatitude?: number | null;
  userLongitude?: number | null;
  onPressSpot?: (spot: MapPinSpot) => void;
}

const MAP_HEIGHT = 240;
const SINGLE_PIN_DELTA = 0.08;

export function RestaurantMap({
  spots,
  userLatitude,
  userLongitude,
  onPressSpot,
}: RestaurantMapProps) {
  const reduceMotion = useReduceMotion();
  const mapRef = useRef<MapView>(null);
  const pinned = pinnedRestaurantSpots(spots);
  const hasUser =
    userLatitude != null
    && userLongitude != null
    && Number.isFinite(userLatitude)
    && Number.isFinite(userLongitude);
  const first = pinned[0];
  const centerLat = hasUser ? (userLatitude as number) : first?.latitude;
  const centerLng = hasUser ? (userLongitude as number) : first?.longitude;
  const motionRef = useRef(reduceMotion);
  motionRef.current = reduceMotion;
  const previousCenter = useRef<string | null>(null);

  useEffect(() => {
    if (centerLat == null || centerLng == null) {
      previousCenter.current = null;
      return;
    }
    const key = centerLat + ':' + centerLng;
    const previous = previousCenter.current;
    previousCenter.current = key;
    if (previous !== null && previous !== key) {
      mapRef.current?.animateToRegion(
        {
          latitude: centerLat,
          longitude: centerLng,
          latitudeDelta: SINGLE_PIN_DELTA,
          longitudeDelta: SINGLE_PIN_DELTA,
        },
        motionRef.current ? 0 : 300,
      );
    }
  }, [centerLat, centerLng]);

  if (!first && !hasUser) return null;
  const latitude = centerLat ?? 0;
  const longitude = centerLng ?? 0;
  return (
    <MapView
      ref={mapRef}
      testID="restaurant-map"
      style={styles.map}
      initialRegion={{
        latitude,
        longitude,
        latitudeDelta: SINGLE_PIN_DELTA,
        longitudeDelta: SINGLE_PIN_DELTA,
      }}
    >
      {hasUser ? (
        <Marker
          testID="map-you-are-here"
          coordinate={{ latitude: userLatitude as number, longitude: userLongitude as number }}
          title="You are here"
          pinColor={COLORS.info}
        >
          <View testID="map-you-are-here" style={styles.youAreHere} accessibilityLabel="You are here" />
        </Marker>
      ) : null}
      {pinned.map((spot) => {
        const score = spots.find(
          (row) =>
            row.restaurantName === spot.restaurantName
            && row.city === spot.city
            && row.latitude === spot.latitude
            && row.longitude === spot.longitude,
        )?.score ?? null;
        const color = score == null ? COLORS.primary : bitterBandColor(score);
        return (
          <Marker
            key={restaurantSpotKey(spot)}
            coordinate={{ latitude: spot.latitude, longitude: spot.longitude }}
            title={spot.restaurantName}
            description={score == null ? undefined : formatBitterScore(score)}
            onPress={() => onPressSpot?.(spot)}
          >
            <View
              testID="map-score-pin"
              style={[styles.pin, { backgroundColor: color }]}
              accessibilityLabel={
                score == null
                  ? spot.restaurantName
                  : `${spot.restaurantName}, score ${formatBitterScore(score)}`
              }
            >
              <Text style={styles.pinScore}>{score == null ? '·' : formatBitterScore(score)}</Text>
            </View>
          </Marker>
        );
      })}
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: {
    height: MAP_HEIGHT,
    marginBottom: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
  },
  pin: {
    minWidth: THEME.minTouch,
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  pinScore: {
    color: COLORS.dark,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    fontVariant: ['tabular-nums'],
  },
  youAreHere: {
    width: THEME.spacing.md,
    height: THEME.spacing.md,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: COLORS.info,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
});
