import { Link, Stack } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import { Screen } from '@/components/Screen';
import { COLORS, THEME } from '@/constants/colors';

export default function NotFoundScreen() {
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Page not found' }} />
      <Text style={styles.text} accessibilityRole="header">
        This page does not exist.
      </Text>
      <Link href="/" style={styles.link} accessibilityRole="link" accessibilityLabel="Go home">
        <Text style={styles.linkText}>Go home</Text>
      </Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  text: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '600',
    marginTop: THEME.spacing.xxl,
  },
  link: {
    marginTop: THEME.spacing.lg,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  linkText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
});
