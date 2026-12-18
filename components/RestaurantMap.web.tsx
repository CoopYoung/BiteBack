import type { RestaurantSpot } from '@/lib/restaurants';

interface RestaurantMapProps {
  spots: RestaurantSpot[];
}

/** react-native-maps has no web build. The screen list is the fallback. */
export function RestaurantMap(_props: RestaurantMapProps) {
  return null;
}
