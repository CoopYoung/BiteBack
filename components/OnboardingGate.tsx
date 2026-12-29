import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { OnboardingFlow } from '@/components/OnboardingFlow';
import { markOnboarded, updateUserProfile } from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { subscribeConnectivity } from '@/lib/connectivity';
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

const RETRY_MS = 15000;
const REQUEST_TIMEOUT_MS = 15000;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out')), REQUEST_TIMEOUT_MS);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function OnboardingGate({ children }: OnboardingGateProps) {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const userId = user?.id;
  const onboardedAt = user?.onboarded_at;
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const currentUser = useRef(userId);
  const refreshRef = useRef(refreshUser);

  useLayoutEffect(() => {
    currentUser.current = userId;
    refreshRef.current = refreshUser;
  }, [userId, refreshUser]);
  const pending = useRef<Set<string>>(new Set());
  const completed = useRef<Set<string>>(new Set());
  const inFlight = useRef<Set<string>>(new Set());

  const syncCompletion = useCallback(
    async (id: string) => {
      if (currentUser.current !== id || inFlight.current.has(id) || !pending.current.has(id)) {
        return;
      }
      inFlight.current.add(id);
      try {
        await withTimeout(markOnboarded(id));
        pending.current.delete(id);
        if (currentUser.current === id) {
          await refreshRef.current();
        }
      } catch {
        // Local or in-memory completion still hides the flow. Retry below.
      } finally {
        inFlight.current.delete(id);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setReady(true);
      setVisible(false);
      return;
    }
    void (async () => {
      const stored = await readLocalOnboardingComplete(userId);
      if (cancelled) return;
      const local = stored || completed.current.has(userId);
      const demoMode = isDemoMode();
      if (onboardedAt) {
        pending.current.delete(userId);
      } else if (local && !demoMode) {
        pending.current.add(userId);
        void syncCompletion(userId);
      }
      setVisible(
        shouldShowOnboarding({
          isSignedIn: true,
          onboardedAt,
          localCompleted: local,
          demoMode,
          demoSessionSeen: readDemoOnboardingSessionSeen(),
          skipFlag: skipOnboardingFlag(),
        }),
      );
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, onboardedAt, syncCompletion]);

  useEffect(() => {
    if (!userId || isDemoMode()) return;
    const retry = () => {
      void syncCompletion(userId);
    };
    const unsubscribe = subscribeConnectivity((online) => {
      if (online) retry();
    });
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') retry();
    });
    const timer = setInterval(retry, RETRY_MS);
    return () => {
      unsubscribe();
      appState.remove();
      clearInterval(timer);
    };
  }, [userId, syncCompletion]);

  const persistComplete = useCallback(async () => {
    if (!userId) return;
    setVisible(false);
    if (isDemoMode()) {
      writeDemoOnboardingSessionSeen();
      try {
        await markOnboarded();
        await refreshUser();
      } catch {
        // Session completion still hides the flow.
      }
      return;
    }
    completed.current.add(userId);
    pending.current.add(userId);
    await writeLocalOnboardingComplete(userId);
    await syncCompletion(userId);
  }, [refreshUser, syncCompletion, userId]);

  const handleSkip = useCallback(() => {
    void persistComplete();
  }, [persistComplete]);

  const handleFinish = useCallback(
    (input: { city: string; country: string | null; scanFirst: boolean }) => {
      void (async () => {
        if (!userId) return;
        setVisible(false);
        if (isDemoMode()) {
          writeDemoOnboardingSessionSeen();
        } else {
          completed.current.add(userId);
          await writeLocalOnboardingComplete(userId);
        }
        if (input.scanFirst) router.push('/(tabs)/scan');
        if (userId && (input.city || input.country) && currentUser.current === userId) {
          try {
            await withTimeout(
              updateUserProfile(userId, {
                ...(input.city ? { city: input.city } : {}),
                ...(input.country ? { country: input.country } : {}),
              }),
            );
            if (currentUser.current === userId) await refreshUser();
          } catch {
            if (currentUser.current === userId) {
              showAlert(
                'Location not saved',
                'You can set your city and country later on your Profile.',
              );
            }
          }
        }
        if (currentUser.current === userId) await persistComplete();
      })();
    },
    [persistComplete, refreshUser, router, userId],
  );

  const showing = ready && visible;

  return (
    <View style={styles.root}>
      <View
        style={styles.root}
        accessibilityElementsHidden={showing}
        importantForAccessibility={showing ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {showing ? (
        <OnboardingFlow
          key={userId}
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
