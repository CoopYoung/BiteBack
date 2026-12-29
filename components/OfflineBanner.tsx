import { Text, StyleSheet } from 'react-native';
import { useConnectivity } from '@/hooks/useConnectivity';
import { COLORS, THEME } from '@/constants/colors';

/** Small status strip shown while the app believes the network is down. */
export function OfflineBanner() {
  const { isOffline } = useConnectivity();
  if (!isOffline) return null;
  return (
    <Text
      style={styles.banner}
      testID="offline-banner"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel="You are offline. Some actions may not work until the connection returns."
    >
      You are offline. Some actions may not work until the connection returns.
    </Text>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: COLORS.gray800,
    color: COLORS.warning,
    textAlign: 'center',
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    fontSize: THEME.fonts.sm,
  },
});
