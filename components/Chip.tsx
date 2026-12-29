import { Pressable, StyleSheet, Text } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
}

/** Neutral segmented chip. Selected state uses contrast, not the accent. */
export function Chip({
  label,
  selected = false,
  onPress,
  testID,
  accessibilityLabel,
}: ChipProps) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.selected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text style={[styles.label, selected ? styles.labelSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: {
    backgroundColor: COLORS.surfaceOverlay,
    borderColor: COLORS.gray500,
  },
  pressed: {
    opacity: 0.8,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  labelSelected: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
  },
});
