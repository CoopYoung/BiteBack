import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface AvatarProps {
  name?: string | null;
  size?: number;
  testID?: string;
}

function initialsFrom(name?: string | null): string {
  const parts = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`.toUpperCase();
}

/** Initials on a tinted circle. Flat fill, no gradient. */
export function Avatar({ name, size = 40, testID }: AvatarProps) {
  const initials = initialsFrom(name);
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
