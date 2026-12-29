import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SettingSwitch } from '@/components/SettingSwitch';
import { useAuth } from '@/contexts/AuthContext';
import { fetchNotificationPreferences, setNotificationPreferences } from '@/lib/api';
import { defaultNotificationPreferences } from '@/lib/notifications';
import type { NotificationPreferences } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const TOGGLES: {
  key: keyof Omit<NotificationPreferences, 'user_id' | 'updated_at'>;
  label: string;
  testID: string;
}[] = [
  { key: 'likes', label: 'Likes', testID: 'notify-pref-likes' },
  { key: 'comments', label: 'Comments', testID: 'notify-pref-comments' },
  { key: 'follows', label: 'Follows', testID: 'notify-pref-follows' },
  { key: 'go_verdicts', label: "Friends' Go verdicts", testID: 'notify-pref-go' },
  { key: 'bitter_trends', label: 'Bitter Scale and restaurant trends', testID: 'notify-pref-bitter' },
  { key: 'budget_reminders', label: 'Budget reminders', testID: 'notify-pref-budget' },
];

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      setPrefs(await fetchNotificationPreferences(user.id));
    } catch {
      setError('Could not load notification settings');
      setPrefs(defaultNotificationPreferences(user.id));
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const handleToggle = useCallback(
    (key: keyof Omit<NotificationPreferences, 'user_id' | 'updated_at'>, value: boolean) => {
      if (!user?.id || !prefs) return;
      const next = { ...prefs, [key]: value };
      setPrefs(next);
      setIsSaving(true);
      void (async () => {
        try {
          const saved = await setNotificationPreferences(user.id, {
            likes: next.likes,
            comments: next.comments,
            follows: next.follows,
            go_verdicts: next.go_verdicts,
            bitter_trends: next.bitter_trends,
            budget_reminders: next.budget_reminders,
          });
          setPrefs(saved);
          setError(null);
        } catch {
          setPrefs(prefs);
          setError('Could not save notification settings');
        } finally {
          setIsSaving(false);
        }
      })();
    },
    [prefs, user?.id]
  );

  return (
    <Screen>
      <ScreenHeader
        title="Notification settings"
        onBack={() => router.back()}
        backTestID="notification-settings-back"
      />
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.help}>
            Choose which alerts BiteBack stores for you. Turning a category off stops new alerts of that kind.
          </Text>
          {error ? (
            <Text testID="notification-settings-error" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {TOGGLES.map((toggle) => (
            <View key={toggle.key} style={styles.row}>
              <SettingSwitch
                testID={toggle.testID}
                label={toggle.label}
                value={prefs?.[toggle.key] ?? true}
                onValueChange={(value) => {
                  if (!isSaving) handleToggle(toggle.key, value);
                }}
              />
            </View>
          ))}
          <Text testID="notification-settings-always" style={styles.help}>
            Moderation and account security notices are always delivered.
          </Text>
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loader: { marginTop: THEME.spacing.xl },
  body: { paddingVertical: THEME.spacing.md, gap: THEME.spacing.sm },
  help: { color: COLORS.gray400, fontSize: THEME.fonts.base, marginBottom: THEME.spacing.sm },
  error: { color: COLORS.danger, fontSize: THEME.fonts.base },
  row: {
    minHeight: THEME.minTouch,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
});
