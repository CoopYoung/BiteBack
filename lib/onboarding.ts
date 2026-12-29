/** First-run onboarding steps and visibility rules. */

import { SCORE_EXPLANATION, SCORE_EXPLANATION_TITLE } from '@/lib/scoreCopy';

export const ONBOARDING_STEP_COUNT = 4;

export const ONBOARDING_STEPS = [
  {
    id: 'scan',
    title: 'Scan a receipt',
    body: 'Photograph a restaurant receipt to see calories per dollar for that meal.',
  },
  {
    id: 'bitter',
    title: SCORE_EXPLANATION_TITLE,
    body: SCORE_EXPLANATION,
  },
  {
    id: 'discover',
    title: 'Discover and leaderboards',
    body: 'Find Go now and Avoid lists for your city, then see how diners rank on the boards.',
  },
  {
    id: 'verdicts',
    title: 'Go or Avoid',
    body: 'Mark a restaurant Go or Avoid. Friends\' picks collect recent Go verdicts from people you follow.',
  },
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];

export interface OnboardingVisibilityInput {
  isSignedIn: boolean;
  onboardedAt?: string | null;
  localCompleted: boolean;
  demoMode: boolean;
  demoSessionSeen: boolean;
  skipFlag: boolean;
}

/** True when the signed-in diner should see first-run onboarding. */
export function shouldShowOnboarding(input: OnboardingVisibilityInput): boolean {
  if (!input.isSignedIn || input.skipFlag) return false;
  if (input.demoMode) return !input.demoSessionSeen;
  if (input.localCompleted) return false;
  return !input.onboardedAt;
}

export function nextOnboardingStep(step: number): number {
  if (step < 0) return 0;
  if (step >= ONBOARDING_STEP_COUNT - 1) return ONBOARDING_STEP_COUNT - 1;
  return step + 1;
}

export function previousOnboardingStep(step: number): number {
  if (step <= 0) return 0;
  return step - 1;
}

export function isLastOnboardingStep(step: number): boolean {
  return step >= ONBOARDING_STEP_COUNT - 1;
}

export function onboardingStorageKey(userId: string): string {
  return `onboarding:completed:${userId}`;
}

export const DEMO_ONBOARDING_SESSION_KEY = 'onboarding:demo-session-seen';

/** Test-only bypass for demo builds. Real signed-in diners always follow their saved state. */
export function skipOnboardingFlag(): boolean {
  return (
    process.env.EXPO_PUBLIC_SKIP_ONBOARDING === '1' &&
    process.env.EXPO_PUBLIC_DEMO === '1'
  );
}
