import type { RestaurantSpot } from '@/lib/restaurants';

export interface MapPinSpot extends RestaurantSpot {
  score?: number | null;
}

interface RestaurantMapProps {
  spots: MapPinSpot[];
  userLatitude?: number | null;
  userLongitude?: number | null;
  onPressSpot?: (spot: MapPinSpot) => void;
}

/** react-native-maps has no web build. The screen list is the fallback. */
export function RestaurantMap(_props: RestaurantMapProps) {
  return null;
}
