import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface BadgeProps {
  label: string;
  testID?: string;
  tone?: 'neutral' | 'warning' | 'danger' | 'success';
}

/** Small status pill. Use only for exceptions, not default row metadata. */
export function Badge({ label, testID, tone = 'neutral' }: BadgeProps) {
  const toneStyle =
    tone === 'warning'
      ? styles.warning
      : tone === 'danger'
        ? styles.danger
        : tone === 'success'
          ? styles.success
          : styles.neutral;
  const textStyle =
    tone === 'warning'
      ? styles.warningText
      : tone === 'danger'
        ? styles.dangerText
        : tone === 'success'
          ? styles.successText
          : styles.neutralText;

  return (
    <View testID={testID} style={[styles.badge, toneStyle]}>
      <Text style={[styles.label, textStyle]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  label: {
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  neutral: {
    backgroundColor: COLORS.surfaceRaised,
    borderColor: COLORS.hairline,
  },
  warning: {
    backgroundColor: COLORS.surfaceRaised,
    borderColor: COLORS.warning,
  },
  danger: {
    backgroundColor: COLORS.surfaceRaised,
    borderColor: COLORS.danger,
  },
  success: {
    backgroundColor: COLORS.surfaceRaised,
    borderColor: COLORS.success,
  },
  neutralText: {
    color: COLORS.white,
  },
  warningText: {
    color: COLORS.warning,
  },
  dangerText: {
    color: COLORS.danger,
  },
  successText: {
    color: COLORS.success,
  },
});
