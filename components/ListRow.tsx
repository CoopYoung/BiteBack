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
      {showChevron && canPress ? <Icon name="chevron" size={20} color={COLORS.gray400} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  selected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.gray700,
  },
  pressed: {
    backgroundColor: COLORS.gray700,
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
    fontWeight: '600',
  },
  subtitle: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
});
