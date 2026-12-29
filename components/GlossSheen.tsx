import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GLASS } from '@/constants/colors';

interface GlossSheenProps {
  radius?: number;
}

/** Subtle top-left highlight. Static; never animated. */
export function GlossSheen({ radius = 0 }: GlossSheenProps) {
  return (
    <View pointerEvents="none" style={[styles.wrap, { borderRadius: radius }]}>
      <LinearGradient
        colors={[GLASS.sheenStart, GLASS.sheenEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.85, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
});
