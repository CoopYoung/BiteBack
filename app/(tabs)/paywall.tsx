import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { ScreenHeader } from '@/components/ScreenHeader';
import { PressableScale } from '@/components/PressableScale';
import { useAuth } from '@/contexts/AuthContext';
import {
  configurePurchases,
  demoPurchasePremium,
  demoRestorePremium,
  fetchMySubscription,
  fetchPaywallPackages,
  isDemoMode,
  openManageSubscriptions,
  purchasePaywallPackage,
  purchasesAvailability,
  restorePaywallPurchases,
  subscriptionManagementUrl,
  syncPremium,
  type PaywallPackage,
} from '@/lib/api';
import { COLORS, THEME } from '@/constants/colors';

type PaywallStatus = 'idle' | 'loading' | 'cancelled' | 'pending' | 'error' | 'success';

const BENEFITS = ['100 receipt scans a day', '10 crowd picks'];

const AUTO_RENEW =
  'Payment is charged to your Apple ID or Google Play account at confirmation. The subscription renews automatically unless you cancel at least 24 hours before the end of the current period. Your account is charged for renewal within 24 hours before the period ends. Manage or cancel in your store account settings.';

export default function PaywallScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const availability = purchasesAvailability();
  const [packages, setPackages] = useState<PaywallPackage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<PaywallStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const isPremium = user?.is_premium === true;

  const load = useCallback(async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      if (user?.id) {
        await configurePurchases(user.id);
      }
      if (availability === 'unsupported') {
        setPackages([]);
        return;
      }
      const next = await fetchPaywallPackages();
      setPackages(next);
      setSelectedId((current) => current ?? next[0]?.identifier ?? null);
      await fetchMySubscription().catch(() => null);
    } catch {
      setStatus('error');
      setMessage('Could not load plans.');
    } finally {
      setIsLoading(false);
    }
  }, [availability, user?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const selected = useMemo(
    () => packages.find((entry) => entry.identifier === selectedId) ?? null,
    [packages, selectedId],
  );

  const finishPremium = async (kind: 'purchase' | 'restore') => {
    let active: boolean;
    if (isDemoMode()) {
      // Demo restore only reports an earlier demo purchase. It never grants one.
      active = kind === 'purchase' ? demoPurchasePremium().is_premium === true : demoRestorePremium().is_premium === true;
    } else {
      active = (await syncPremium()).isPremium;
    }
    await refreshUser();
    if (!active) {
      setStatus('error');
      setMessage(
        kind === 'restore'
          ? 'No active Premium purchase was found to restore.'
          : 'Purchase finished, but premium is not active yet. Try Restore purchases.',
      );
      return;
    }
    setStatus('success');
    setMessage('Premium is on. You now get 100 scans a day and 10 crowd picks.');
  };

  const handlePurchase = async () => {
    if (!selected) return;
    setStatus('loading');
    setMessage(null);
    const outcome = await purchasePaywallPackage(selected.identifier);
    if (outcome.status === 'cancelled') {
      setStatus('cancelled');
      setMessage(outcome.message ?? 'Purchase cancelled.');
      return;
    }
    if (outcome.status === 'pending') {
      setStatus('pending');
      setMessage(outcome.message ?? 'Purchase pending.');
      return;
    }
    if (outcome.status !== 'purchased') {
      setStatus('error');
      setMessage(outcome.message ?? 'Could not complete the purchase.');
      return;
    }
    try {
      await finishPremium('purchase');
    } catch {
      setStatus('error');
      setMessage('Purchase finished, but premium could not be confirmed yet. Try Restore purchases.');
    }
  };

  const handleRestore = async () => {
    setStatus('loading');
    setMessage(null);
    const outcome = await restorePaywallPurchases();
    if (outcome.status !== 'purchased') {
      setStatus(outcome.status === 'cancelled' ? 'cancelled' : 'error');
      setMessage(outcome.message ?? 'Could not restore purchases.');
      return;
    }
    try {
      await finishPremium('restore');
    } catch {
      setStatus('error');
      setMessage('Could not confirm restored purchases.');
    }
  };

  const handleManage = async () => {
    const url = await subscriptionManagementUrl();
    if (url) {
      await Linking.openURL(url);
      return;
    }
    const opened = await openManageSubscriptions();
    if (!opened) {
      setMessage('Manage the subscription in your App Store or Google Play account.');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <ScreenHeader
          title="BiteBack Premium"
          subtitle="More scans and more crowd picks"
          onBack={() => router.back()}
          backTestID="paywall-back"
        />
      </View>
      <FlatList
        data={availability === 'unsupported' || isPremium ? [] : packages}
        keyExtractor={(item) => item.identifier}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {isPremium ? (
              <Text testID="paywall-already" style={styles.lead}>
                Premium is already on for this account.
              </Text>
            ) : (
              <Text testID="paywall-lead" style={styles.lead}>
                Free diners get 10 scans a day and 3 crowd picks. Premium raises both limits.
              </Text>
            )}
            {BENEFITS.map((benefit) => (
              <Text key={benefit} testID="paywall-benefit" style={styles.benefit}>
                {benefit}
              </Text>
            ))}
            {availability === 'unsupported' ? (
              <Text testID="paywall-unsupported" style={styles.notice}>
                Purchases are available in the iOS and Android app
              </Text>
            ) : null}
            {availability === 'demo' ? (
              <Text testID="paywall-demo" style={styles.notice}>
                Demo checkout never charges a card or store account.
              </Text>
            ) : null}
            {availability === 'expo-go' ? (
              <Text testID="paywall-expo-go" style={styles.notice}>
                Expo Go uses RevenueCat preview mode. Use a development build for store purchases.
              </Text>
            ) : null}
            {isLoading ? <ActivityIndicator color={COLORS.white} style={styles.spinner} /> : null}
          </View>
        }
        renderItem={({ item }) => {
          const selectedPackage = item.identifier === selectedId;
          return (
            <PressableScale
              testID={`paywall-package-${item.packageType.toLowerCase()}`}
              onPress={() => setSelectedId(item.identifier)}
              accessibilityRole="button"
              accessibilityLabel={`${item.periodLabel} plan, ${item.priceString}`}
              accessibilityState={{ selected: selectedPackage }}
              style={[styles.packageRow, selectedPackage ? styles.packageSelected : null]}
            >
              <View style={styles.packageCopy}>
                <Text style={styles.packageTitle}>{item.periodLabel}</Text>
                <Text style={styles.packagePrice}>{item.priceString}</Text>
              </View>
            </PressableScale>
          );
        }}
        ListFooterComponent={
          <View style={styles.footer}>
            {status !== 'idle' && status !== 'loading' && message ? (
              <Text
                testID={`paywall-${status}`}
                style={status === 'error' ? styles.error : styles.notice}
                accessibilityLiveRegion="polite"
              >
                {message}
              </Text>
            ) : null}
            {status === 'loading' ? (
              <Text testID="paywall-loading" style={styles.notice}>
                Working…
              </Text>
            ) : null}
            {!isPremium && availability !== 'unsupported' ? (
              <Button
                testID="paywall-subscribe"
                title={selected ? `Subscribe · ${selected.priceString}` : 'Subscribe'}
                onPress={() => {
                  void handlePurchase();
                }}
                disabled={!selected || status === 'loading' || isLoading}
                loading={status === 'loading'}
                accessibilityLabel="Subscribe to BiteBack Premium"
              />
            ) : null}
            {availability !== 'unsupported' ? (
              <Button
                testID="paywall-restore"
                title="Restore purchases"
                variant="secondary"
                onPress={() => {
                  void handleRestore();
                }}
                disabled={status === 'loading'}
                accessibilityLabel="Restore purchases"
              />
            ) : null}
            <Button
              testID="paywall-manage"
              title="Manage subscription"
              variant="ghost"
              onPress={() => {
                void handleManage();
              }}
              accessibilityLabel="Manage subscription"
            />
            <Text testID="paywall-autorenew" style={styles.legal}>
              {AUTO_RENEW}
            </Text>
            <PressableScale
              testID="paywall-terms"
              onPress={() => router.push('/(tabs)/terms')}
              accessibilityRole="link"
              accessibilityLabel="Terms of use"
              style={styles.legalLink}
            >
              <Text style={styles.legalLinkText}>Terms of use</Text>
            </PressableScale>
            <PressableScale
              testID="paywall-privacy"
              onPress={() => router.push('/(tabs)/privacy')}
              accessibilityRole="link"
              accessibilityLabel="Privacy policy"
              style={styles.legalLink}
            >
              <Text style={styles.legalLinkText}>Privacy policy</Text>
            </PressableScale>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.sm,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.xxl,
    gap: THEME.spacing.sm,
  },
  headerBlock: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  lead: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
  },
  benefit: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  notice: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  error: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
  },
  spinner: { marginVertical: THEME.spacing.md },
  packageRow: {
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
  },
  packageSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surfaceRaised,
  },
  packageCopy: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  packageTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  packagePrice: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontVariant: ['tabular-nums'],
  },
  footer: {
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.md,
  },
  legal: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
  },
  legalLink: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  legalLinkText: {
    color: COLORS.link,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
});
