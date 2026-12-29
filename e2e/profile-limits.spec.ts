import { expect, test } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

test('profile name field stops at the display-name cap', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const username = `limit${stamp}`.slice(0, 20);
  await page.goto('/');
  await page.getByText('Sign up', { exact: true }).click();
  await page.getByTestId('signup-username').fill(username);
  await page.getByTestId('signup-email').fill(`${username}@biteback.test`);
  await page.getByTestId('signup-password').fill('password123');
  await page.getByTestId('signup-confirm').fill('password123');
  await page.getByTestId('signup-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-edit').click();
  const input = page.getByTestId('profile-name-input');
  await input.fill('N'.repeat(80));
  await expect(input).toHaveValue('N'.repeat(64));
});
