import { StyleSheet, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface ListSkeletonProps {
  rows?: number;
  testID?: string;
  accessibilityLabel?: string;
}

export function ListSkeleton({
  rows = 4,
  testID = 'list-skeleton',
  accessibilityLabel = 'Loading list',
}: ListSkeletonProps) {
  return (
    <View
      testID={testID}
      style={styles.list}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
    >
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.row} testID={`${testID}-row`}>
          <View style={styles.lineWide} />
          <View style={styles.lineNarrow} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  row: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  lineWide: {
    height: THEME.spacing.md,
    width: '70%',
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.gray700,
  },
  lineNarrow: {
    height: THEME.spacing.sm,
    width: '40%',
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.gray700,
  },
});
