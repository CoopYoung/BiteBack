import { ReactNode, useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { OnboardingFlow } from '@/components/OnboardingFlow';
import { markOnboarded, updateUserProfile } from '@/lib/api';
import { isDemoMode } from '@/lib/demo';
import { shouldShowOnboarding, skipOnboardingFlag } from '@/lib/onboarding';
import {
  readDemoOnboardingSessionSeen,
  readLocalOnboardingComplete,
  writeDemoOnboardingSessionSeen,
  writeLocalOnboardingComplete,
} from '@/lib/onboardingStorage';

interface OnboardingGateProps {
  children: ReactNode;
}

export function OnboardingGate({ children }: OnboardingGateProps) {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const userId = user?.id;
    if (!userId) {
      setReady(true);
      setVisible(false);
      return;
    }
    void (async () => {
      const local = await readLocalOnboardingComplete(userId);
      if (cancelled) return;
      setVisible(
        shouldShowOnboarding({
          isSignedIn: true,
          onboardedAt: user.onboarded_at,
          localCompleted: local,
          demoMode: isDemoMode(),
          demoSessionSeen: readDemoOnboardingSessionSeen(),
          skipFlag: skipOnboardingFlag(),
        }),
      );
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.onboarded_at]);

  const persistComplete = useCallback(async () => {
    if (!user?.id) return;
    if (isDemoMode()) {
      writeDemoOnboardingSessionSeen();
    } else {
      await writeLocalOnboardingComplete(user.id);
    }
    setVisible(false);
    try {
      await markOnboarded();
      await refreshUser();
    } catch {
      // Local or session completion still hides the flow.
    }
  }, [refreshUser, user?.id]);

  const handleSkip = useCallback(() => {
    void persistComplete();
  }, [persistComplete]);

  const handleFinish = useCallback(
    (input: { city: string; country: string | null; scanFirst: boolean }) => {
      void (async () => {
        if (user?.id && (input.city || input.country)) {
          try {
            await updateUserProfile(user.id, {
              ...(input.city ? { city: input.city } : {}),
              ...(input.country ? { country: input.country } : {}),
            });
            await refreshUser();
          } catch {
            // City and country can still be set later on Profile.
          }
        }
        await persistComplete();
        if (input.scanFirst) router.push('/(tabs)/scan');
      })();
    },
    [persistComplete, refreshUser, router, user?.id],
  );

  return (
    <View style={styles.root}>
      {children}
      {ready && visible ? (
        <OnboardingFlow
          initialCity={user?.city ?? ''}
          initialCountry={user?.country}
          onSkip={handleSkip}
          onFinish={handleFinish}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
