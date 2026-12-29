import { useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import { REPORT_NOTE_MAX, REPORT_REASON_LABELS } from '@/lib/moderation';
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

  const close = () => {
    setReason(null);
    setNote('');
    onCancel();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="report-sheet">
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
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.gray900,
    justifyContent: 'center',
    padding: THEME.spacing.lg,
  },
  sheet: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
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
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: THEME.spacing.sm,
  },
  cancel: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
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
