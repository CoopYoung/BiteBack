import { StyleSheet } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';

/** Tab bar frost. Content can scroll beneath because the bar is translucent. */
export function GlassTabBarBackground() {
  return <GlassSurface testID="tab-bar-glass" style={styles.fill} strong />;
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 0,
  },
});
