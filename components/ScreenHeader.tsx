import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { COLORS, THEME } from '@/constants/colors';

interface ScreenHeaderProps {
  title: string;
  titleTestID?: string;
  onBack?: () => void;
  backTestID?: string;
  trailing?: React.ReactNode;
}

export function ScreenHeader({
  title,
  titleTestID,
  onBack,
  backTestID,
  trailing,
}: ScreenHeaderProps) {
  return (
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
      <Text testID={titleTestID} style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {trailing ?? <View style={styles.spacer} />}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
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
  title: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
  },
  spacer: {
    width: THEME.minTouch,
  },
});
