import { expect, test } from '@playwright/test';

async function signInDemo(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

test('opens privacy and terms from the signed-out login screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('auth-privacy-link').filter({ visible: true })).toBeVisible();
  await page.getByTestId('auth-privacy-link').filter({ visible: true }).click();
  await expect(page.getByTestId('privacy-screen')).toBeVisible();
  await expect(page.getByText(/third-party AI vision service/i)).toBeVisible();
  await page.getByTestId('privacy-back').click();
  await expect(page.getByTestId('auth-privacy-link').filter({ visible: true })).toBeVisible();

  await page.getByTestId('auth-terms-link').filter({ visible: true }).click();
  await expect(page.getByTestId('terms-screen')).toBeVisible();
  await expect(page.getByText(/not medical, dietary, or financial advice/i)).toBeVisible();
});

test('shows estimate labels, report actions, and no premium checkout copy', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('home-receipt-card').first().click();
  await expect(page.getByTestId('calorie-estimate-notice')).toBeVisible();
  await expect(page.getByTestId('review-report-demo-rev-1')).toBeVisible();
  await page.getByTestId('review-author-demo-rev-1').click();
  await expect(page.getByTestId('diner-name')).toHaveText('Sam (sample)');
  await expect(page.getByTestId('diner-block')).toBeVisible();
  await page.getByTestId('diner-back').click();
  await expect(page.getByTestId('review-report-demo-rev-1')).toBeVisible();

  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-delete')).toBeVisible();
  await expect(page.getByText('Premium checkout is not available yet.')).toHaveCount(0);
  await expect(page.getByTestId('profile-plan-note')).toHaveText('Scan limits follow this plan.');
});
