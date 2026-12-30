import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SettingSwitch } from '@/components/SettingSwitch';
import { useAuth } from '@/contexts/AuthContext';
import { fetchNotificationPreferences, setNotificationPreferences } from '@/lib/api';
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
  { key: 'bitter_trends', label: 'Score and restaurant trends', testID: 'notify-pref-bitter' },
  { key: 'saved_changes', label: 'Saved restaurant and dish changes', testID: 'notify-pref-saved' },
  { key: 'budget_reminders', label: 'Budget reminders', testID: 'notify-pref-budget' },
];

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      setPrefs(await fetchNotificationPreferences(user.id));
    } catch {
      setError('Could not load notification settings');
      setPrefs(null);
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
      if (!user?.id || !prefs || savingRef.current) return;
      savingRef.current = true;
      const next = { ...prefs, [key]: value };
      setPrefs(next);
      void (async () => {
        try {
          const saved = await setNotificationPreferences(user.id, {
            likes: next.likes,
            comments: next.comments,
            follows: next.follows,
            go_verdicts: next.go_verdicts,
            bitter_trends: next.bitter_trends,
            budget_reminders: next.budget_reminders,
            saved_changes: next.saved_changes,
          });
          setPrefs(saved);
          setError(null);
        } catch {
          setPrefs(prefs);
          setError('Could not save notification settings');
        } finally {
          savingRef.current = false;
        }
      })();
    },
    [prefs, user?.id]
  );

  return (
    <Screen>
      <ScreenHeader
        title="Notification settings"
        onBack={() =>
          router.navigate(from === 'profile' ? '/(tabs)/profile' : '/(tabs)/notifications')
        }
        backTestID="notification-settings-back"
      />
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.white} style={styles.loader} />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.help}>
            Choose which notifications you want to get.
          </Text>
          {error ? (
            <Text testID="notification-settings-error" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {!prefs && error ? (
            <Button title="Try again" variant="secondary" onPress={() => void load()} testID="notification-settings-retry" />
          ) : null}
          {prefs
            ? TOGGLES.map((toggle) => (
                <Pressable
                  key={toggle.key}
                  testID={toggle.testID + '-row'}
                  accessible={false}
                  tabIndex={-1}
                  onPress={() => handleToggle(toggle.key, !prefs[toggle.key])}
                  style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
                >
                  <View pointerEvents="none">
                    <SettingSwitch
                      testID={toggle.testID}
                      label={toggle.label}
                      value={prefs[toggle.key]}
                      onValueChange={(value) => handleToggle(toggle.key, value)}
                    />
                  </View>
                </Pressable>
              ))
            : null}
          <Text testID="notification-settings-always" style={[styles.help, styles.always]}>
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
    justifyContent: 'center',
    paddingVertical: THEME.spacing.sm,
    borderWidth: 1,
    borderColor: COLORS.gray700,
  },
  pressed: {
    backgroundColor: COLORS.gray700,
  },
  always: { marginTop: THEME.spacing.sm },
});
