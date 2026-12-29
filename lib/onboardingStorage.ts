import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEMO_ONBOARDING_SESSION_KEY,
  onboardingStorageKey,
} from '@/lib/onboarding';

let demoSessionSeen = false;

export async function readLocalOnboardingComplete(userId: string): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(onboardingStorageKey(userId));
    return value === '1';
  } catch {
    return false;
  }
}

export async function writeLocalOnboardingComplete(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(onboardingStorageKey(userId), '1');
  } catch {
    // Local persistence is a fallback. The server stamp still hides the flow.
  }
}

export function readDemoOnboardingSessionSeen(): boolean {
  if (demoSessionSeen) return true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(DEMO_ONBOARDING_SESSION_KEY) === '1';
    }
  } catch {
    return demoSessionSeen;
  }
  return false;
}

export function writeDemoOnboardingSessionSeen(): void {
  demoSessionSeen = true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DEMO_ONBOARDING_SESSION_KEY, '1');
    }
  } catch {
    // In-memory flag still covers this session.
  }
}

export function resetDemoOnboardingSessionForTests(): void {
  demoSessionSeen = false;
}
