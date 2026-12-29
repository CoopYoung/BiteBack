import type { Page } from '@playwright/test';

/** Existing flows land on Home. Skip first-run onboarding when it appears. */
export async function skipOnboardingIfShown(page: Page): Promise<void> {
  const skip = page.getByTestId('onboarding-skip');
  try {
    await skip.waitFor({ state: 'visible', timeout: 4000 });
    await skip.click();
  } catch {
    // Already onboarded, or the skip flag hid the flow.
  }
}
