import { StyleSheet, View } from 'react-native';
import { ListSkeleton } from '@/components/ListSkeleton';
import { COLORS, THEME } from '@/constants/colors';

/** Dish-page placeholder that mirrors the dial, history, and metric cards. */
export function DishSkeleton() {
  return (
    <View
      testID="dish-loading"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading dish"
      style={styles.wrap}
    >
      <View style={styles.dialCard}>
        <View style={styles.dial} />
        <View style={styles.band} />
      </View>
      <ListSkeleton rows={3} testID="dish-skeleton" accessibilityLabel="Loading dish details" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: THEME.spacing.sm,
  },
  dialCard: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  dial: {
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: COLORS.surfaceOverlay,
  },
  band: {
    width: 64,
    height: THEME.spacing.md,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.surfaceOverlay,
  },
});
