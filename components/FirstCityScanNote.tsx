import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { GlassSurface } from '@/components/GlassSurface';
import { COLORS, THEME } from '@/constants/colors';
import { SPRING_SUCCESS, useReduceMotion } from '@/lib/motion';

interface FirstCityScanNoteProps {
  city: string;
  visible: boolean;
  testID?: string;
}

/** Rare-delight note after a diner's first scored scan in a city. */
export function FirstCityScanNote({
  city,
  visible,
  testID = 'first-city-scan',
}: FirstCityScanNoteProps) {
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.94);
  const opacity = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    if (!visible) {
      opacity.set(0);
      return;
    }
    opacity.set(1);
    if (reduceMotion) {
      scale.set(1);
      return;
    }
    scale.set(withSpring(1, { ...SPRING_SUCCESS, reduceMotion: ReduceMotion.System }));
  }, [opacity, reduceMotion, scale, visible]);

  const motion = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }],
  }));

  if (!visible) return null;

  const label = city.trim() || 'this city';

  return (
    <Animated.View testID={testID} style={motion}>
      <GlassSurface style={styles.glass}>
        <Text style={styles.title} accessibilityRole="header">
          You started the {label} map
        </Text>
        <Text testID={`${testID}-body`} style={styles.body}>
          This is your first scored scan here. Invite a friend so Go now and Avoid can unlock.
        </Text>
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  glass: {
    marginHorizontal: THEME.pagePadding,
    marginBottom: THEME.spacing.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.lg,
    alignItems: 'center',
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
});
