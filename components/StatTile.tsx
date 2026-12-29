import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface StatTileProps {
  value: string;
  label: string;
  testID?: string;
  valueTestID?: string;
}

/** Compact metric tile. Numbers use tabular figures and sit above a muted label. */
export function StatTile({ value, label, testID, valueTestID }: StatTileProps) {
  return (
    <View testID={testID} style={styles.tile}>
      <Text testID={valueTestID} style={styles.value}>
        {value}
      </Text>
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.sm,
    alignItems: 'flex-start',
    gap: THEME.spacing.xs,
  },
  value: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
    fontVariant: ['tabular-nums'],
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
});
