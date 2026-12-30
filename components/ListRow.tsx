import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { COLORS, THEME } from '@/constants/colors';

interface ListRowProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  showChevron?: boolean;
  tone?: 'default' | 'danger';
  inset?: boolean;
  embedded?: boolean;
}

/** Full-row press target with a chevron and a pressed highlight. */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  testID,
  accessibilityLabel,
  selected = false,
  disabled = false,
  showChevron = true,
  tone = 'default',
  inset = false,
  embedded = false,
}: ListRowProps) {
  const label = accessibilityLabel ?? (subtitle ? `${title}. ${subtitle}` : title);
  const canPress = Boolean(onPress) && !disabled;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!canPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityState={{
        ...(selected ? { selected: true } : {}),
        ...(disabled ? { disabled: true } : {}),
      }}
      style={({ pressed }) => [
        styles.row,
        inset ? styles.inset : null,
        embedded ? styles.embedded : null,
        selected ? styles.selected : null,
        disabled ? styles.disabled : null,
        pressed && canPress ? styles.pressed : null,
      ]}
    >
      {leading}
      <View style={styles.copy}>
        <Text style={[styles.title, tone === 'danger' ? styles.danger : null]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {showChevron && canPress ? <Icon name="chevron" size={20} color={COLORS.gray500} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  embedded: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingRight: THEME.spacing.xs,
  },
  inset: {
    borderRadius: 0,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: 'transparent',
  },
  selected: {
    backgroundColor: COLORS.surfaceRaised,
  },
  pressed: {
    backgroundColor: COLORS.surfaceRaised,
  },
  disabled: {
    opacity: 0.5,
  },
  danger: {
    color: COLORS.danger,
  },
  copy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
  },
});
