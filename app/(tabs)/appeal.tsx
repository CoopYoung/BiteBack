import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { ScreenHeader } from '@/components/ScreenHeader';
import { fetchOwnAppeals, submitContentAppeal } from '@/lib/api';
import { APPEAL_REASON_MAX, isAppealTarget } from '@/lib/moderation';
import type { AppealTarget, ContentAppeal } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

export default function AppealScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ targetType?: string; targetId?: string }>();
  const targetType = typeof params.targetType === 'string' ? params.targetType : '';
  const targetId = typeof params.targetId === 'string' ? params.targetId : '';
  const [reason, setReason] = useState('');
  const [existing, setExisting] = useState<ContentAppeal | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      if (!isAppealTarget(targetType) || !targetId) {
        setError('This appeal is missing the hidden item.');
        setExisting(null);
        return;
      }
      const rows = await fetchOwnAppeals();
      setExisting(rows.find((row) => row.target_type === targetType && row.target_id === targetId) ?? null);
    } catch {
      setError('Could not load your appeal');
    } finally {
      setIsLoading(false);
    }
  }, [targetId, targetType]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const handleSubmit = () => {
    if (!isAppealTarget(targetType) || !targetId || isSaving) return;
    setIsSaving(true);
    setError(null);
    void (async () => {
      try {
        const saved = await submitContentAppeal({
          targetType: targetType as AppealTarget,
          targetId,
          reason,
        });
        setExisting(saved);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Could not send the appeal');
      } finally {
        setIsSaving(false);
      }
    })();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title="Appeal" onBack={() => router.back()} backTestID="appeal-back" />
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : (
        <View style={styles.body}>
          <Text style={styles.copy}>
            Tell us why this hidden item should be restored. You can appeal once.
          </Text>
          {existing ? (
            <Text testID="appeal-existing" style={styles.status}>
              {existing.status === 'open'
                ? 'Your appeal is waiting for review.'
                : existing.status === 'restored'
                  ? 'Your appeal restored this item.'
                  : 'Your appeal was reviewed. This item stays hidden.'}
            </Text>
          ) : (
            <>
              <TextInput
                testID="appeal-reason"
                style={styles.input}
                placeholder="Why should this be restored?"
                placeholderTextColor={COLORS.gray400}
                value={reason}
                onChangeText={setReason}
                maxLength={APPEAL_REASON_MAX}
                multiline
              />
              <Button
                testID="appeal-submit"
                title="Send appeal"
                accessibilityLabel="Send appeal"
                disabled={isSaving || reason.trim().length === 0}
                loading={isSaving}
                onPress={handleSubmit}
              />
            </>
          )}
          {error ? (
            <Text testID="appeal-error" style={styles.error}>
              {error}
            </Text>
          ) : null}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.dark },
  top: {
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.sm,
  },
  loader: { marginTop: THEME.spacing.xl },
  body: { padding: THEME.pagePadding, gap: THEME.fieldGap },
  copy: { color: COLORS.gray300, fontSize: THEME.fonts.base },
  status: { color: COLORS.white, fontSize: THEME.fonts.base },
  input: {
    backgroundColor: COLORS.gray900,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    minHeight: THEME.minTouch,
  },
  error: { color: COLORS.danger, fontSize: THEME.fonts.sm },
});
