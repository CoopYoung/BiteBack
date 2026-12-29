import { expect, test, type Page } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

async function signUp(page: Page) {
  const stamp = Date.now().toString(36);
  const username = `off${stamp}`.slice(0, 20);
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
}

const API_GLOB = 'http://127.0.0.1:54321/**';

test('shows the offline banner when API calls are blocked and hides it on recovery', async ({
  page,
}) => {
  await signUp(page);
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);

  await page.route(API_GLOB, (route) => route.abort());

  await page.getByTestId('tab-leaderboard').click();
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('tab-home').click();

  await expect(page.getByTestId('offline-banner')).toBeVisible();

  await page.unroute(API_GLOB);

  await page.reload();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
});
