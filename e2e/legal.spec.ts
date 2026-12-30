import { expect, test } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

test('opens legal screens from Profile and keeps account deletion reachable', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const username = `legal${stamp}`.slice(0, 20);
  const email = `${username}@biteback.test`;
  const password = 'password123';

  await page.goto('/');
  await page.getByText('Sign up', { exact: true }).click();
  await page.getByTestId('signup-username').fill(username);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill(password);
  await page.getByTestId('signup-confirm').fill(password);
  await page.getByTestId('signup-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-delete')).toBeVisible();
  await expect(page.getByText('Delete Account')).toBeVisible();

  await page.getByTestId('profile-privacy').click();
  await expect(page.getByTestId('privacy-screen')).toBeVisible();
  await expect(page.getByTestId('privacy-screen').getByText('Privacy policy')).toBeVisible();
  await expect(page.getByTestId('privacy-screen').getByTestId('legal-draft-notice')).toHaveText(
    'Draft - owner must review before launch',
  );
  await expect(page.getByTestId('privacy-screen').getByText(/foreground location/i)).toBeVisible();
  await page.getByTestId('privacy-back').click();

  await page.getByTestId('profile-terms').click();
  await expect(page.getByTestId('terms-screen')).toBeVisible();
  await expect(page.getByTestId('terms-screen').getByText('Terms of use')).toBeVisible();
  await page.getByTestId('terms-back').click();

  await page.getByTestId('profile-about').click();
  await expect(page.getByTestId('about-screen')).toBeVisible();
  await expect(page.getByTestId('about-version')).toBeVisible();
  await expect(page.getByTestId('about-build')).toBeVisible();
  await expect(page.getByTestId('about-commit')).toBeVisible();
  await page.getByTestId('about-back').click();

  await page.getByTestId('profile-licenses').click();
  await expect(page.getByTestId('licenses-screen')).toBeVisible();
  await expect(page.getByTestId('licenses-screen').getByText('Open-source licenses')).toBeVisible();
  await page.getByTestId('licenses-back').click();

  await expect(page.getByTestId('profile-delete')).toBeVisible();
});
