import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import {
  formatRatingChip,
  formatRatingCount,
  formatWouldOrderAgain,
  type RatingSummary,
} from '@/lib/ratings';

interface RatingChipsProps {
  summary: RatingSummary;
  testID?: string;
}

export function RatingChips({ summary, testID = 'rating-chips' }: RatingChipsProps) {
  if (summary.count === 0) {
    return (
      <Text testID={`${testID}-empty`} style={styles.empty}>
        No meal ratings yet.
      </Text>
    );
  }

  const chips = [
    formatRatingChip('Taste', summary.avgTaste),
    formatRatingChip('Quality', summary.avgQuality),
    formatRatingChip('Portion', summary.avgPortion),
    formatWouldOrderAgain(summary.wouldOrderAgainPct),
    formatRatingCount(summary.count),
  ].filter((chip): chip is string => chip != null);

  return (
    <View testID={testID} style={styles.row}>
      {chips.map((chip) => (
        <Text key={chip} testID={`${testID}-chip`} style={styles.chip}>
          {chip}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  chip: {
    color: COLORS.white,
    backgroundColor: COLORS.surfaceOverlay,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: THEME.spacing.xs,
    paddingHorizontal: THEME.spacing.sm,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    overflow: 'hidden',
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
});
