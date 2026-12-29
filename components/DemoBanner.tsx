import { Text, StyleSheet } from 'react-native';
import { isDemoMode } from '@/lib/demo';
import { COLORS, THEME } from '@/constants/colors';

/** Labels the sample session so a demo click-through is not mistaken for live data. */
export function DemoBanner({ spaced = false }: { spaced?: boolean }) {
  if (!isDemoMode()) return null;
  return (
    <Text style={[styles.banner, spaced && styles.spaced]} testID="demo-banner">
      Sample data. This session is not connected to Supabase.
    </Text>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: COLORS.surface,
    color: COLORS.textSecondary,
    textAlign: 'center',
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    fontSize: THEME.fonts.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  spaced: {
    marginTop: THEME.spacing.md,
  },
});
