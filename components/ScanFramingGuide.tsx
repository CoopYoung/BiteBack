import { StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { COLORS, THEME } from '@/constants/colors';

const TIPS = [
  'Lay the receipt flat',
  'Fill the frame',
  'Use good light',
  'Include the top and date',
] as const;

interface ScanFramingGuideProps {
  compact?: boolean;
}

/** Framing corners and short capture tips. Tips stay visible on web gallery upload. */
export function ScanFramingGuide({ compact = false }: ScanFramingGuideProps) {
  return (
    <View style={styles.wrap} testID="scan-framing-guide">
      {compact ? null : (
        <View style={styles.frame} accessibilityLabel="Receipt framing guide">
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
      )}
      <GlassSurface testID="scan-photo-tips" style={styles.tips} strong>
        <Text style={styles.tipsTitle}>Photo tips</Text>
        {TIPS.map((tip) => (
          <Text key={tip} style={styles.tip}>
            {tip}
          </Text>
        ))}
      </GlassSurface>
    </View>
  );
}

const CORNER = 24;

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: THEME.spacing.md,
    width: '100%',
  },
  frame: {
    width: '78%',
    aspectRatio: 0.62,
    maxHeight: 280,
  },
  corner: {
    position: 'absolute',
    width: CORNER,
    height: CORNER,
    borderColor: COLORS.primary,
  },
  tl: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: THEME.borderRadius.sm,
  },
  tr: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: THEME.borderRadius.sm,
  },
  bl: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: THEME.borderRadius.sm,
  },
  br: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: THEME.borderRadius.sm,
  },
  tips: {
    width: '100%',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.xs,
  },
  tipsTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  tip: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
});
