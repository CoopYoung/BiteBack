import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { COLORS, THEME } from '@/constants/colors';

interface ListRowProps {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
  selected?: boolean;
  showChevron?: boolean;
}

/** Full-row press target with a chevron and a pressed highlight. */
export function ListRow({
  title,
  subtitle,
  trailing,
  onPress,
  testID,
  accessibilityLabel,
  selected = false,
  showChevron = true,
}: ListRowProps) {
  const label = accessibilityLabel ?? (subtitle ? `${title}. ${subtitle}` : title);

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityState={selected ? { selected: true } : undefined}
      style={({ pressed }) => [
        styles.row,
        selected ? styles.selected : null,
        pressed && onPress ? styles.pressed : null,
      ]}
    >
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {showChevron && onPress ? <Icon name="chevron" size={20} color={COLORS.gray400} /> : null}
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
