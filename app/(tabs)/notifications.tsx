import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { fetchNotifications, markNotificationsRead } from '@/lib/api';
import { notificationText } from '@/lib/notifications';
import { formatDate } from '@/lib/utils';
import type { AppNotification } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

export default function NotificationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const rows = await fetchNotifications(user.id);
      setNotes(rows);
      try {
        await markNotificationsRead(
          user.id,
          rows.map((row) => row.id)
        );
      } catch {
        // The list is already on screen. The unread count can clear on the next visit.
      }
    } catch {
      setError('Could not load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <TouchableOpacity testID="notifications-back" onPress={() => router.back()} style={styles.back}>
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Notifications</Text>
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity testID="notifications-retry" onPress={() => void load()}>
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text testID="notifications-empty" style={styles.emptyText}>
              No notifications yet
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              testID="notification-row"
              style={[styles.row, item.read_at == null && styles.rowUnread]}
              onPress={() =>
                router.push({ pathname: '/(tabs)/diner', params: { userId: item.actor_id } })
              }
            >
              <Text style={styles.body}>{notificationText(item.kind, item.actor_name)}</Text>
              <Text style={styles.date}>{formatDate(item.created_at)}</Text>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.dark },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: { padding: THEME.spacing.sm },
  title: { color: COLORS.white, fontSize: THEME.fonts.lg, fontWeight: '600' },
  loader: { marginTop: THEME.spacing.xl },
  list: { padding: THEME.spacing.md, gap: THEME.spacing.sm },
  row: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.xs,
  },
  rowUnread: { borderLeftWidth: 4, borderLeftColor: COLORS.primary },
  body: { color: COLORS.white, fontSize: THEME.fonts.base },
  date: { color: COLORS.gray500, fontSize: THEME.fonts.sm },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: { color: COLORS.gray400, fontSize: THEME.fonts.base, textAlign: 'center' },
  retry: { color: COLORS.primary, fontWeight: '600' },
});
