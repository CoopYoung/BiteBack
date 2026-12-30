import { Platform, StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { PressableScale } from '@/components/PressableScale';
import { COLORS, THEME } from '@/constants/colors';
import type { LocationPromptPhase } from '@/hooks/useForegroundLocation';

interface LocationRationaleProps {
  phase: LocationPromptPhase;
  cityLabel: string;
  onContinue: () => void;
  onDismiss: () => void;
  onOpenSettings: () => void;
}

export function LocationRationale({
  phase,
  cityLabel,
  onContinue,
  onDismiss,
  onOpenSettings,
}: LocationRationaleProps) {
  if (phase !== 'rationale' && phase !== 'denied' && phase !== 'unavailable') {
    return null;
  }

  const denied = phase === 'denied' || phase === 'unavailable';
  const title = denied ? 'Using your city instead' : 'Find restaurants near you';
  const body = denied
    ? `Location is off, so BiteBack is showing ${cityLabel}. ` +
      (Platform.OS === 'web'
        ? 'You can allow location in your browser settings.'
        : 'You can turn on foreground location in Settings.')
    : 'BiteBack uses your location while the app is open to sort nearby restaurants and preselect your city. The precise fix stays on this device. Nearby search sends a rounded point, about 1 km. Saving a receipt also stores a rounded point. A restaurant appears on the map only after at least three diners contribute to that location.';

  return (
    <GlassSurface testID="location-rationale" style={styles.card} strong>
      <Text testID="location-rationale-title" style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{body}</Text>
      <View style={styles.actions}>
        {denied ? (
          Platform.OS !== 'web' ? (
            <PressableScale
              testID="location-open-settings"
              accessibilityRole="button"
              accessibilityLabel="Open Settings"
              onPress={onOpenSettings}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>Open Settings</Text>
            </PressableScale>
          ) : null
        ) : (
          <PressableScale
            testID="location-allow"
            accessibilityRole="button"
            accessibilityLabel="Continue to location permission"
            onPress={onContinue}
            style={styles.primary}
          >
            <Text style={styles.primaryText}>Continue</Text>
          </PressableScale>
        )}
        <PressableScale
          testID="location-not-now"
          accessibilityRole="button"
          accessibilityLabel="Not now"
          onPress={onDismiss}
          style={styles.secondary}
        >
          <Text style={styles.secondaryText}>Not now</Text>
        </PressableScale>
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
    gap: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  body: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  primary: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
  },
  secondary: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: COLORS.white,
    fontWeight: THEME.weight.medium,
  },
});
