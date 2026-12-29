import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface AvatarProps {
  name?: string | null;
  handle?: string | null;
  size?: number;
  testID?: string;
}

function lettersOnly(value: string): string {
  return value.replace(/[^A-Za-z]/g, '');
}

export function initialsFrom(name?: string | null, handle?: string | null): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .map(lettersOnly)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`.toUpperCase();
  }
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  const fallback = lettersOnly(handle ?? '');
  if (fallback) return fallback.slice(0, 1).toUpperCase();
  return 'U';
}

/** Initials on a tinted circle. Flat fill, no gradient. */
export function Avatar({ name, handle, size = 40, testID }: AvatarProps) {
  const initials = initialsFrom(name, handle);
  return (
    <View
      testID={testID}
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
      accessibilityRole="image"
      accessibilityLabel={name ? `${name} avatar` : 'Avatar'}
    >
      <Text style={[styles.initials, { fontSize: size >= 64 ? THEME.fonts.xl : THEME.fonts.base }]}>
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    backgroundColor: COLORS.surfaceOverlay,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: COLORS.white,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
  },
});
