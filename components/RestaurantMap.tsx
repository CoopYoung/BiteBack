import { StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { pinnedRestaurantSpots, restaurantSpotKey, type RestaurantSpot } from '@/lib/restaurants';
import { COLORS, THEME } from '@/constants/colors';

interface RestaurantMapProps {
  spots: RestaurantSpot[];
}

const MAP_HEIGHT = 240;
const SINGLE_PIN_DELTA = 0.08;

export function RestaurantMap({ spots }: RestaurantMapProps) {
  const pinned = pinnedRestaurantSpots(spots);
  const first = pinned[0];
  if (!first) return null;

  return (
    <MapView
      testID="restaurant-map"
      style={styles.map}
      initialRegion={{
        latitude: first.latitude,
        longitude: first.longitude,
        latitudeDelta: SINGLE_PIN_DELTA,
        longitudeDelta: SINGLE_PIN_DELTA,
      }}
    >
      {pinned.map((spot) => (
        <Marker
          key={restaurantSpotKey(spot)}
          coordinate={{ latitude: spot.latitude, longitude: spot.longitude }}
          title={spot.restaurantName}
          description={`${spot.bestScore.toFixed(0)} cal/$`}
          pinColor={COLORS.primary}
        />
      ))}
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: {
    height: MAP_HEIGHT,
    marginBottom: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
  },
});
