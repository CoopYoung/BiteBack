import { Modal, Pressable, StyleSheet, Text } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { COLORS, THEME } from '@/constants/colors';
import { SCORE_EXPLANATION, SCORE_EXPLANATION_TITLE } from '@/lib/scoreCopy';

interface ScoreInfoSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Short sheet that explains the 0–100 restaurant score. */
export function ScoreInfoSheet({ visible, onClose }: ScoreInfoSheetProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        testID="score-info-backdrop"
        accessibilityRole="button"
        accessibilityLabel="Dismiss score explanation"
        style={styles.backdrop}
        onPress={onClose}
      >
        <Pressable
          testID="score-info-sheet"
          accessibilityRole="summary"
          onPress={() => undefined}
          style={styles.sheetWrap}
        >
          <GlassSurface style={styles.sheet}>
            <Text testID="score-info-title" style={styles.title}>
              {SCORE_EXPLANATION_TITLE}
            </Text>
            <Text testID="score-info-body" style={styles.body}>
              {SCORE_EXPLANATION}
            </Text>
            <Pressable
              testID="score-info-close"
              accessibilityRole="button"
              accessibilityLabel="Close score explanation"
              onPress={onClose}
              style={styles.close}
            >
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.gray900,
    justifyContent: 'flex-end',
    padding: THEME.spacing.md,
  },
  sheetWrap: {
    width: '100%',
  },
  sheet: {
    padding: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
  },
  close: {
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
});
