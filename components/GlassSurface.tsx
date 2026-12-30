import { ReactNode } from 'react';
import { Platform, StyleSheet, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GLASS, THEME } from '@/constants/colors';

interface GlassSurfaceProps {
  children?: ReactNode;
  testID?: string;
  style?: ViewStyle;
  intensity?: number;
  strong?: boolean;
  hairline?: boolean;
}

function blurSupported(): boolean {
  if (Platform.OS === 'ios' || Platform.OS === 'android') return true;
  if (Platform.OS !== 'web') return false;
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return CSS.supports('backdrop-filter', 'blur(8px)') || CSS.supports('-webkit-backdrop-filter', 'blur(8px)');
}

/** Frosted glass with a translucent solid fallback when blur is unsupported. */
export function GlassSurface({
  children,
  testID,
  style,
  intensity = GLASS.blurIntensity,
  strong = false,
  hairline = true,
}: GlassSurfaceProps) {
  const canBlur = blurSupported();
  const fill = strong ? GLASS.fillStrong : GLASS.fill;

  return (
    <View testID={testID} style={[styles.wrap, style]}>
      {canBlur ? (
        <BlurView
          intensity={intensity}
          tint={GLASS.tint}
          experimentalBlurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View pointerEvents="none" style={[styles.fill, { backgroundColor: fill }]} />
      {hairline ? <View pointerEvents="none" style={styles.hairline} /> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderRadius: THEME.borderRadius.lg,
    shadowColor: GLASS.shadow,
    shadowOpacity: 1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  hairline: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
    borderColor: GLASS.hairline,
    borderRadius: THEME.borderRadius.lg,
  },
});
