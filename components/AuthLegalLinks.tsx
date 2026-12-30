import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { COLORS, THEME } from '@/constants/colors';

/** Privacy and terms links that stay reachable before sign-in. */
export function AuthLegalLinks() {
  return (
    <View style={styles.row}>
      <Link href="/(auth)/privacy" asChild>
        <Pressable testID="auth-privacy-link" accessibilityRole="link" style={styles.linkHit}>
          <Text style={styles.link}>Privacy policy</Text>
        </Pressable>
      </Link>
      <Text style={styles.sep}>·</Text>
      <Link href="/(auth)/terms" asChild>
        <Pressable testID="auth-terms-link" accessibilityRole="link" style={styles.linkHit}>
          <Text style={styles.link}>Terms of use</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.lg,
  },
  linkHit: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
  },
  link: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  sep: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
  },
});
