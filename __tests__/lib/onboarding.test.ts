import {
  ONBOARDING_STEPS,
  isLastOnboardingStep,
  nextOnboardingStep,
  previousOnboardingStep,
  shouldShowOnboarding,
} from '@/lib/onboarding';

describe('onboarding flow logic', () => {
  const base = {
    isSignedIn: true,
    onboardedAt: null as string | null,
    localCompleted: false,
    demoMode: false,
    demoSessionSeen: false,
    skipFlag: false,
  };

  it('covers scan, the score explanation, Discover, and verdicts', () => {
    expect(ONBOARDING_STEPS).toHaveLength(4);
    expect(ONBOARDING_STEPS.map((step) => step.id)).toEqual([
      'scan',
      'bitter',
      'discover',
      'verdicts',
    ]);
    expect(ONBOARDING_STEPS[1]?.body).toContain('Sweet deal');
    expect(ONBOARDING_STEPS[1]?.body).toContain('Bitter - avoid');
  });

  it('shows for a signed-in diner who has not finished', () => {
    expect(shouldShowOnboarding(base)).toBe(true);
  });

  it('hides after a server stamp, a local stamp, or a skip flag', () => {
    expect(shouldShowOnboarding({ ...base, onboardedAt: '2026-12-29T00:00:00.000Z' })).toBe(false);
    expect(shouldShowOnboarding({ ...base, localCompleted: true })).toBe(false);
    expect(shouldShowOnboarding({ ...base, skipFlag: true })).toBe(false);
    expect(shouldShowOnboarding({ ...base, isSignedIn: false })).toBe(false);
  });

  it('shows demo onboarding once per session unless skipped', () => {
    expect(shouldShowOnboarding({ ...base, demoMode: true, demoSessionSeen: false })).toBe(true);
    expect(shouldShowOnboarding({ ...base, demoMode: true, demoSessionSeen: true })).toBe(false);
    expect(shouldShowOnboarding({ ...base, demoMode: true, skipFlag: true })).toBe(false);
  });

  it('steps forward and back without leaving the range', () => {
    expect(nextOnboardingStep(0)).toBe(1);
    expect(nextOnboardingStep(3)).toBe(3);
    expect(previousOnboardingStep(0)).toBe(0);
    expect(previousOnboardingStep(2)).toBe(1);
    expect(isLastOnboardingStep(3)).toBe(true);
    expect(isLastOnboardingStep(1)).toBe(false);
  });
});
