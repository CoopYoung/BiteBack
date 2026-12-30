import { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useSegments, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { SplashScreen } from '@/components/SplashScreen';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ToastHost } from '@/components/ToastHost';
import { startConnectivityTracking } from '@/lib/connectivity';
import { installUnhandledRejectionHandler } from '@/lib/api';
import { PremiumSession } from '@/components/PremiumSession';
import { COLORS } from '@/constants/colors';

function RootLayoutContent() {
  const { isSignedIn, isLoading, needsPasswordReset } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    // A recovery link signs the diner in before they choose a new password.
    // Hold them on that screen until the password is saved.
    if (needsPasswordReset) {
      const onNewPassword = segments.some((segment) => segment === 'new-password');
      if (!onNewPassword) {
        router.replace('/(auth)/new-password');
      }
      return;
    }

    if (!isSignedIn && !inAuthGroup) {
      router.replace('/(auth)');
    } else if (isSignedIn && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isSignedIn, isLoading, needsPasswordReset, segments]);

  if (isLoading) {
    return <SplashScreen />;
  }

  return (
    <View style={styles.root}>
      <OfflineBanner />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      <ToastHost />
      <StatusBar style="auto" />
    </View>
  );
}

export default function RootLayout() {
  useFrameworkReady();

  useEffect(() => {
    startConnectivityTracking();
    installUnhandledRejectionHandler();
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ErrorBoundary screen="root">
          <AuthProvider>
            <PremiumSession />
            <RootLayoutContent />
          </AuthProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
});
