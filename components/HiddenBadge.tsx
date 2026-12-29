import { StyleSheet, Text } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import { HIDDEN_PENDING_REVIEW } from '@/lib/moderation';

interface HiddenBadgeProps {
  testID?: string;
}

export function HiddenBadge({ testID = 'hidden-pending-review' }: HiddenBadgeProps) {
  return (
    <Text testID={testID} accessibilityLabel={HIDDEN_PENDING_REVIEW} style={styles.badge}>
      {HIDDEN_PENDING_REVIEW}
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    color: COLORS.warning,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
