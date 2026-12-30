import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { GlassSurface } from '@/components/GlassSurface';
import { PressableScale } from '@/components/PressableScale';
import { COLORS, THEME } from '@/constants/colors';
import { useReduceMotion } from '@/lib/motion';
import type { ReceiptPhotoIssue } from '@/lib/receiptPhotoCheck';

interface ScanPhotoPreviewProps {
  uri: string;
  canEdit: boolean;
  issues: ReceiptPhotoIssue[];
  busy: boolean;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onCrop: () => void;
  onRetake: () => void;
  onContinue: () => void;
  onUseAnyway: () => void;
}

export function ScanPhotoPreview({
  uri,
  canEdit,
  issues,
  busy,
  onRotateLeft,
  onRotateRight,
  onCrop,
  onRetake,
  onContinue,
  onUseAnyway,
}: ScanPhotoPreviewProps) {
  const reduceMotion = useReduceMotion();
  const warned = issues.length > 0;

  return (
    <ScrollView
      testID="scan-photo-preview"
      style={[styles.screen, reduceMotion ? styles.screenStill : null]}
      contentContainerStyle={styles.content}
    >
      <Text style={styles.title}>{warned ? 'Retake this photo?' : 'Check the photo'}</Text>
      <Image
        testID="scan-preview-image"
        source={{ uri }}
        style={styles.image}
        resizeMode="contain"
        accessibilityLabel="Receipt photo preview"
      />
      {canEdit ? (
        <View style={styles.editRow}>
          <PressableScale
            testID="scan-preview-rotate-left"
            onPress={onRotateLeft}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Rotate left"
            style={styles.editButton}
          >
            <Text style={styles.editLabel}>Rotate left</Text>
          </PressableScale>
          <PressableScale
            testID="scan-preview-rotate-right"
            onPress={onRotateRight}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Rotate right"
            style={styles.editButton}
          >
            <Text style={styles.editLabel}>Rotate right</Text>
          </PressableScale>
          <PressableScale
            testID="scan-preview-crop"
            onPress={onCrop}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Crop to receipt"
            style={styles.editButton}
          >
            <Text style={styles.editLabel}>Crop</Text>
          </PressableScale>
        </View>
      ) : null}
      {warned ? (
        <GlassSurface testID="scan-precheck-warning" style={styles.warning} strong>
          <Text style={styles.warningTitle}>This photo may waste a scan</Text>
          {issues.map((issue) => (
            <Text key={issue.code} testID={`scan-precheck-${issue.code}`} style={styles.warningBody}>
              {issue.reason}
            </Text>
          ))}
        </GlassSurface>
      ) : (
        <Text testID="scan-preview-ok" style={styles.ok}>
          Looks readable. Scanning sends this photo to a third-party AI vision service. Continue to scan, or retake if the top or date is missing.
        </Text>
      )}
      {warned ? (
        <Text testID="scan-preview-warning-privacy" style={styles.ok}>
          Scanning sends this photo to a third-party AI vision service.
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          testID="scan-preview-retake"
          title="Retake"
          variant="secondary"
          onPress={onRetake}
          disabled={busy}
        />
        {warned ? (
          <Button
            testID="scan-preview-use-anyway"
            title="Use anyway"
            variant="ghost"
            onPress={onUseAnyway}
            disabled={busy}
          />
        ) : (
          <Button
            testID="scan-preview-continue"
            title="Scan receipt"
            onPress={onContinue}
            disabled={busy}
            loading={busy}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  screenStill: {
    opacity: 1,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  image: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 160,
    height: 320,
    width: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
  },
  editRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: THEME.spacing.sm,
  },
  editButton: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editLabel: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  warning: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  warningTitle: {
    color: COLORS.warning,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  warningBody: {
    color: COLORS.gray200,
    fontSize: THEME.fonts.sm,
  },
  ok: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
  },
  actions: {
    gap: THEME.spacing.sm,
  },
});
