import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { GlassSurface } from '@/components/GlassSurface';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SettingSwitch } from '@/components/SettingSwitch';
import { useAuth } from '@/contexts/AuthContext';
import {
  enablePushNotifications,
  fetchNotificationPreferences,
  fetchPushPermissionState,
  setNotificationPreferences,
  setPushPreferences,
} from '@/lib/api';
import { openSystemNotificationSettings, pushSupport, pushUnavailableCopy } from '@/lib/push';
import { isDemoMode } from '@/lib/demo';
import type { NotificationPreferences } from '@/types';
import type { PushPermissionState } from '@/lib/push';
import { COLORS, THEME } from '@/constants/colors';

const TOGGLES: {
  key: keyof Pick<
    NotificationPreferences,
    'likes' | 'comments' | 'follows' | 'go_verdicts' | 'bitter_trends' | 'saved_changes' | 'budget_reminders'
  >;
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

const PUSH_TOGGLES: {
  key: keyof Pick<
    NotificationPreferences,
    | 'push_likes'
    | 'push_comments'
    | 'push_follows'
    | 'push_go_verdicts'
    | 'push_bitter_trends'
    | 'push_saved_changes'
    | 'push_budget_reminders'
    | 'quiet_hours_enabled'
  >;
  label: string;
  testID: string;
}[] = [
  { key: 'push_likes', label: 'Push likes', testID: 'notify-push-likes' },
  { key: 'push_comments', label: 'Push comments', testID: 'notify-push-comments' },
  { key: 'push_follows', label: 'Push follows', testID: 'notify-push-follows' },
  { key: 'push_go_verdicts', label: "Push friends' Go verdicts", testID: 'notify-push-go' },
  { key: 'push_bitter_trends', label: 'Push score and restaurant trends', testID: 'notify-push-bitter' },
  { key: 'push_saved_changes', label: 'Push saved restaurant and dish changes', testID: 'notify-push-saved' },
  { key: 'push_budget_reminders', label: 'Push budget reminders', testID: 'notify-push-budget' },
  { key: 'quiet_hours_enabled', label: 'Quiet hours 10:00 PM – 8:00 AM', testID: 'notify-push-quiet' },
];

function permissionCopy(state: PushPermissionState): string {
  if (state === 'granted') return 'Push is on for this device.';
  if (state === 'denied') return 'Push is off in system settings.';
  if (state === 'unavailable') return pushUnavailableCopy(pushSupport(isDemoMode()).reason);
  return 'Turn on push to get saved changes and friends’ Go verdicts.';
}

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [permission, setPermission] = useState<PushPermissionState>('undetermined');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const [nextPrefs, nextPermission] = await Promise.all([
        fetchNotificationPreferences(user.id),
        fetchPushPermissionState(),
      ]);
      setPrefs(nextPrefs);
      setPermission(nextPermission);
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
    (key: (typeof TOGGLES)[number]['key'], value: boolean) => {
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

  const handlePushToggle = useCallback(
    (key: (typeof PUSH_TOGGLES)[number]['key'], value: boolean) => {
      if (!user?.id || !prefs || savingRef.current) return;
      savingRef.current = true;
      const next = { ...prefs, [key]: value };
      setPrefs(next);
      void (async () => {
        try {
          const saved = await setPushPreferences(user.id, {
            push_likes: next.push_likes,
            push_comments: next.push_comments,
            push_follows: next.push_follows,
            push_go_verdicts: next.push_go_verdicts,
            push_bitter_trends: next.push_bitter_trends,
            push_budget_reminders: next.push_budget_reminders,
            push_saved_changes: next.push_saved_changes,
            quiet_hours_enabled: next.quiet_hours_enabled,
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

  const handleEnablePush = useCallback(() => {
    if (!user?.id) return;
    void (async () => {
      try {
        if (permission === 'denied') {
          await openSystemNotificationSettings();
          setPermission(await fetchPushPermissionState());
          return;
        }
        setPermission(await enablePushNotifications(user.id));
      } catch {
        setError('Could not update push permission');
      }
    })();
  }, [permission, user?.id]);

  const enableLabel = permission === 'denied' ? 'Open system settings' : 'Enable push';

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
          <GlassSurface testID="push-permission-card" style={styles.glass} strong>
            <Text testID="push-permission-state" style={styles.permissionTitle}>
              {permissionCopy(permission)}
            </Text>
            {permission !== 'granted' && permission !== 'unavailable' ? (
              <Button
                title={enableLabel}
                onPress={handleEnablePush}
                testID="push-permission-enable"
                accessibilityLabel={enableLabel}
              />
            ) : null}
          </GlassSurface>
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
          {prefs ? <Text style={styles.section}>Push</Text> : null}
          {prefs
            ? PUSH_TOGGLES.map((toggle) => (
                <Pressable
                  key={toggle.key}
                  testID={toggle.testID + '-row'}
                  accessible={false}
                  tabIndex={-1}
                  onPress={() => handlePushToggle(toggle.key, !prefs[toggle.key])}
                  style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
                >
                  <View pointerEvents="none">
                    <SettingSwitch
                      testID={toggle.testID}
                      label={toggle.label}
                      value={prefs[toggle.key]}
                      onValueChange={(value) => handlePushToggle(toggle.key, value)}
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
  glass: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    minHeight: THEME.minTouch,
  },
  permissionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  section: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    marginTop: THEME.spacing.sm,
  },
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
