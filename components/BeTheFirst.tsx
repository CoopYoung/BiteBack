import { StyleSheet, Text } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { PressableScale } from '@/components/PressableScale';
import { COLORS, THEME } from '@/constants/colors';
import { canShowCrowdPrice } from '@/lib/coldStart';
import { formatCurrency } from '@/lib/utils';

interface BeTheFirstProps {
  title?: string;
  visitCount: number;
  ratingCount: number;
  sampleCount: number;
  priceMin?: number | null;
  priceMax?: number | null;
  testID?: string;
  onScan: () => void;
  onRate?: () => void;
}

export function BeTheFirst({
  title = 'Be the first',
  visitCount,
  ratingCount,
  sampleCount,
  priceMin = null,
  priceMax = null,
  testID = 'be-the-first',
  onScan,
  onRate,
}: BeTheFirstProps) {
  const showPrice =
    canShowCrowdPrice(sampleCount) &&
    priceMin != null &&
    priceMax != null &&
    priceMin > 0 &&
    priceMax > 0;

  return (
    <GlassSurface testID={testID} style={styles.glass}>
      <Text style={styles.kicker}>Be the first</Text>
      <Text testID={`${testID}-title`} style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text testID={`${testID}-visits`} style={styles.body}>
        {visitCount === 0
          ? 'You have not logged a visit here yet.'
          : visitCount === 1
            ? 'You have 1 visit here.'
            : `You have ${visitCount} visits here.`}
      </Text>
      <Text testID={`${testID}-ratings`} style={styles.body}>
        {ratingCount === 1 ? '1 rating so far.' : `${ratingCount} ratings so far.`}
      </Text>
      {showPrice ? (
        <Text testID={`${testID}-price`} style={styles.body}>
          Price range {formatCurrency(priceMin)}–{formatCurrency(priceMax)}
        </Text>
      ) : (
        <Text testID={`${testID}-price-locked`} style={styles.note}>
          Typical price stays hidden until this place has enough crowd samples.
        </Text>
      )}
      <Text style={styles.note}>
        Crowd scores stay hidden until the usual sample floor is met. A rating from you helps the next diner.
      </Text>
      <PressableScale
        testID={`${testID}-scan`}
        accessibilityRole="button"
        accessibilityLabel="Scan a receipt"
        style={styles.primary}
        onPress={onScan}
      >
        <Text style={styles.primaryText}>Scan a receipt</Text>
      </PressableScale>
      {onRate ? (
        <PressableScale
          testID={`${testID}-rate`}
          accessibilityRole="button"
          accessibilityLabel="Rate this meal"
          style={styles.secondary}
          onPress={onRate}
        >
          <Text style={styles.secondaryText}>Rate this meal</Text>
        </PressableScale>
      ) : null}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  glass: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.lg,
  },
  kicker: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
  },
  note: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
  primary: {
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: COLORS.onAccent,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  secondary: {
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
});
