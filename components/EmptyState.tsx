import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  body: string;
  ctaLabel?: string;
  onCtaPress?: () => void;
  testID?: string;
  ctaTestID?: string;
  accessibilityLabel?: string;
}

export function EmptyState({
  icon,
  title,
  body,
  ctaLabel,
  onCtaPress,
  testID = 'empty-state',
  ctaTestID,
  accessibilityLabel,
}: EmptyStateProps) {
  const label = accessibilityLabel ?? `${title}. ${body}`;

  return (
    <View testID={testID} style={styles.container}>
      <View
        style={styles.message}
        accessible
        accessibilityRole="summary"
        accessibilityLabel={label}
      >
        <View
          style={styles.icon}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {icon}
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
      </View>
      {ctaLabel && onCtaPress ? (
        <Pressable
          testID={ctaTestID ?? `${testID}-cta`}
          style={({ pressed }) => [styles.cta, pressed ? styles.pressed : null]}
          onPress={onCtaPress}
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
        >
          <Text style={styles.ctaText}>{ctaLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    padding: THEME.spacing.xl,
    gap: THEME.spacing.sm,
  },
  message: {
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  icon: {
    marginBottom: THEME.spacing.sm,
    width: 56,
    height: 56,
    borderRadius: THEME.borderRadius.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  cta: {
    marginTop: THEME.spacing.sm,
    minHeight: THEME.minTouch,
    backgroundColor: COLORS.primary,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.88,
  },
  ctaText: {
    color: COLORS.onAccent,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
});
