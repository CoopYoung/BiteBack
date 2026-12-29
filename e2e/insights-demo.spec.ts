import { expect, test } from '@playwright/test';

test('sets a monthly budget and shows insights in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-insights').click();
  await expect(page.getByTestId('insights-month-label')).toBeVisible();
  await expect(page.getByTestId('insights-spent')).toBeVisible();
  await expect(page.getByTestId('insights-receipts')).toBeVisible();
  await expect(page.getByTestId('insights-top-meal').first()).toBeVisible();
  await expect(
    page.getByTestId('insights-top-meal').filter({ hasText: 'Sample Salad (sample)' }),
  ).toHaveCount(0);

  await page.getByTestId('insights-budget-input').fill('10');
  await page.getByTestId('insights-budget-save').click();
  await expect(page.getByTestId('insights-budget')).toHaveText('$10.00');
  await expect(page.getByTestId('insights-progress')).toBeVisible();
  await expect(page.getByTestId('insights-projected')).toBeVisible();

  await page.getByTestId('insights-back').click();
  await expect(page.getByTestId('home-budget-nudge')).toBeVisible();
});
