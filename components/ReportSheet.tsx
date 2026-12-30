import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  ReduceMotion,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GlassSurface } from '@/components/GlassSurface';
import { COLORS, THEME } from '@/constants/colors';
import { REPORT_NOTE_MAX, REPORT_REASON_LABELS } from '@/lib/moderation';
import {
  SHEET_HEIGHT_FALLBACK,
  SPRING_SHEET,
  hapticLight,
  project,
  rubberband,
  useReduceMotion,
} from '@/lib/motion';
import { CONTENT_REPORT_REASONS, type ContentReportReason } from '@/types';

interface ReportSheetProps {
  visible: boolean;
  title: string;
  onCancel: () => void;
  onSubmit: (reason: ContentReportReason, note: string) => void;
}

export function ReportSheet({ visible, title, onCancel, onSubmit }: ReportSheetProps) {
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [note, setNote] = useState('');
  const reduceMotion = useReduceMotion();
  const translateY = useSharedValue(SHEET_HEIGHT_FALLBACK);
  const context = useSharedValue(0);
  const height = useSharedValue(SHEET_HEIGHT_FALLBACK);

  const close = useCallback(() => {
    setReason(null);
    setNote('');
    onCancel();
  }, [onCancel]);

  useEffect(() => {
    if (!visible) {
      translateY.set(SHEET_HEIGHT_FALLBACK);
      return;
    }
    if (reduceMotion) {
      translateY.set(0);
      return;
    }
    translateY.set(SHEET_HEIGHT_FALLBACK);
    translateY.set(withSpring(0, { ...SPRING_SHEET, reduceMotion: ReduceMotion.System }));
  }, [reduceMotion, translateY, visible]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(translateY);
          context.set(translateY.get());
        })
        .onUpdate((event) => {
          const next = context.get() + event.translationY;
          translateY.set(next >= 0 ? next : rubberband(next, height.get()));
        })
        .onEnd((event) => {
          const projected = translateY.get() + project(event.velocityY);
          if (projected > height.get() * 0.4) {
            translateY.set(
              withSpring(
                height.get(),
                {
                  ...SPRING_SHEET,
                  velocity: event.velocityY,
                  overshootClamping: true,
                  reduceMotion: ReduceMotion.System,
                },
                (finished) => {
                  if (finished) scheduleOnRN(close);
                },
              ),
            );
          } else {
            translateY.set(
              withSpring(0, {
                duration: 300,
                dampingRatio: 0.8,
                velocity: event.velocityY,
                reduceMotion: ReduceMotion.System,
              }),
            );
            scheduleOnRN(hapticLight);
          }
        }),
    [close, context, height, translateY],
  );

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={close}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View style={[styles.scrim, backdropStyle]} />
        <GestureDetector gesture={pan}>
          <Animated.View
            testID="report-sheet"
            style={[styles.sheetWrap, sheetStyle]}
            onLayout={(event) => {
              height.set(event.nativeEvent.layout.height);
            }}
          >
            <GlassSurface strong style={styles.sheet}>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sheetContent}
              >
                <View style={styles.handle} />
                <Text style={styles.title}>{title}</Text>
                <FlatList
                  data={[...CONTENT_REPORT_REASONS]}
                  keyExtractor={(item) => item}
                  scrollEnabled={false}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      testID={`report-reason-${item}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Report reason ${REPORT_REASON_LABELS[item]}`}
                      onPress={() => setReason(item)}
                      style={[styles.reason, reason === item && styles.reasonOn]}
                    >
                      <Text style={[styles.reasonText, reason === item && styles.reasonTextOn]}>
                        {REPORT_REASON_LABELS[item]}
                      </Text>
                    </TouchableOpacity>
                  )}
                />
                <TextInput
                  testID="report-note"
                  accessibilityLabel="Optional report note"
                  value={note}
                  onChangeText={setNote}
                  placeholder="Optional note"
                  placeholderTextColor={COLORS.gray500}
                  maxLength={REPORT_NOTE_MAX}
                  multiline
                  style={styles.note}
                />
                <View style={styles.actions}>
                  <TouchableOpacity
                    testID="report-cancel"
                    accessibilityRole="button"
                    accessibilityLabel="Cancel report"
                    onPress={close}
                    style={styles.cancel}
                  >
                    <Text style={styles.cancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="report-submit"
                    accessibilityRole="button"
                    accessibilityLabel="Submit report"
                    disabled={!reason}
                    onPress={() => {
                      if (!reason) return;
                      onSubmit(reason, note);
                      setReason(null);
                      setNote('');
                    }}
                    style={[styles.submit, !reason && styles.disabled]}
                  >
                    <Text style={styles.submitText}>Submit report</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </GlassSurface>
          </Animated.View>
        </GestureDetector>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.gray900,
  },
  sheetWrap: {
    padding: THEME.spacing.md,
    maxHeight: '90%',
  },
  sheet: {
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
    maxHeight: '100%',
  },
  sheetContent: {
    gap: THEME.spacing.sm,
    paddingBottom: THEME.spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.gray600,
    marginBottom: THEME.spacing.xs,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  reason: {
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  reasonOn: {
    borderColor: COLORS.hairline,
  },
  reasonText: {
    color: COLORS.gray200,
    fontSize: THEME.fonts.base,
  },
  reasonTextOn: {
    color: COLORS.link,
    fontWeight: THEME.weight.semibold,
  },
  note: {
    backgroundColor: COLORS.gray900,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    minHeight: THEME.minTouch,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: THEME.spacing.sm,
  },
  cancel: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  cancelText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
  },
  submit: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  submitText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  disabled: {
    opacity: 0.6,
  },
});
