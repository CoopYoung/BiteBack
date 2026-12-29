import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { fetchQueuedScanCount, subscribeScanQueue } from '@/lib/api';
import { COLORS, THEME } from '@/constants/colors';

export function PendingSyncBanner() {
  const router = useRouter();
  const { user } = useAuth();
  const [count, setCount] = useState(0);

  const reload = useCallback(async () => {
    if (!user?.id) {
      setCount(0);
      return;
    }
    try {
      setCount(await fetchQueuedScanCount(user.id));
    } catch {
      setCount(0);
    }
  }, [user?.id]);

  useEffect(() => {
    void reload();
    return subscribeScanQueue(() => {
      void reload();
    });
  }, [reload]);

  if (count <= 0) return null;

  const label = count === 1 ? '1 receipt pending sync' : `${count} receipts pending sync`;

  return (
    <TouchableOpacity
      testID="pending-sync-banner"
      onPress={() => router.push('/(tabs)/history')}
      style={styles.banner}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.badge}>
        <Text testID="pending-sync-count" style={styles.badgeText}>
          {count}
        </Text>
      </View>
      <Text style={styles.label}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  badge: {
    minWidth: THEME.spacing.lg,
    height: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: COLORS.warning,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.xs,
  },
  badgeText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
  },
  label: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
