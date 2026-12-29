import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { Icon } from '@/components/Icon';
import { COLORS, THEME } from '@/constants/colors';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  titleTestID?: string;
  onBack?: () => void;
  backTestID?: string;
  trailing?: React.ReactNode;
}

/** Keep a trailing parenthetical with the last word so titles do not wrap as "(sample)". */
export function wrapHeaderTitle(title: string): string {
  return title.replace(/ (\([^)]+\))$/, '\u00A0$1');
}

export function ScreenHeader({
  title,
  subtitle,
  titleTestID,
  onBack,
  backTestID,
  trailing,
}: ScreenHeaderProps) {
  return (
    <GlassSurface testID="screen-header-glass" style={styles.glass}>
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          testID={backTestID}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
        >
          <Icon name="back" size={24} color={COLORS.white} />
        </Pressable>
      ) : null}
      <View style={styles.copy}>
        <Text testID={titleTestID} style={styles.title} accessibilityRole="header" numberOfLines={2}>
          {wrapHeaderTitle(title)}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {trailing ?? <View style={styles.spacer} />}
    </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  glass: {
    borderRadius: THEME.borderRadius.md,
    marginBottom: THEME.spacing.sm,
  },
  header: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.xs,
  },
  back: {
    width: THEME.minTouch,
    height: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  copy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    letterSpacing: THEME.tracking.tight,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.regular,
  },
  spacer: {
    width: THEME.minTouch,
  },
});
