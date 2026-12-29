import { expect, test } from '@playwright/test';

test('shows onboarding for a fresh diner, skips it, and renders an empty history state', async ({
  page,
}) => {
  const stamp = Date.now().toString(36);
  const username = `onboard${stamp}`.slice(0, 20);
  const email = `${username}@biteback.test`;
  const password = 'password123';

  await page.goto('/');
  await page.getByText('Sign up', { exact: true }).click();
  await page.getByTestId('signup-username').fill(username);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill(password);
  await page.getByTestId('signup-confirm').fill(password);
  await page.getByTestId('signup-submit').click();

  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await expect(page.getByTestId('onboarding-title')).toHaveText('Scan a receipt');
  await page.getByTestId('onboarding-skip').click();
  await expect(page.getByTestId('onboarding-flow')).toHaveCount(0);
  await expect(page.getByTestId('home-username')).toHaveText(username);

  await page.getByTestId('home-see-history').click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await expect(page.getByText('No receipts yet')).toBeVisible();
});
