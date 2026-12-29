import { View, Text, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { COLORS, THEME } from '@/constants/colors';

interface ErrorFallbackProps {
  error: Error;
  onRetry: () => void;
  onGoHome: () => void;
}

/** Crash screen. Raw error text is shown only in development. */
export function ErrorFallback({ error, onRetry, onGoHome }: ErrorFallbackProps) {
  return (
    <View style={styles.container} testID="error-fallback" accessibilityRole="alert">
      <Text style={styles.title}>This screen could not load</Text>
      <Text style={styles.body}>Try again, or go home and open it later.</Text>
      {__DEV__ ? (
        <Text style={styles.detail} testID="error-fallback-detail">
          {error.message}
        </Text>
      ) : null}
      <Button title="Try again" onPress={onRetry} testID="error-try-again" />
      <Button title="Go home" onPress={onGoHome} variant="secondary" testID="error-go-home" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  body: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  detail: {
    color: COLORS.warning,
    fontSize: THEME.fonts.small,
    textAlign: 'center',
  },
});
