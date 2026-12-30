import { expect, test } from '@playwright/test';

test('shows the Bitter Scale badge in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-receipt-card').first().click();
  await expect(page.getByTestId('results-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale-score')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale-band')).toBeVisible();
  await expect(page.getByTestId('results-cal-per-dollar')).toBeVisible();
  await expect(page.getByText('calories per dollar', { exact: true })).toBeVisible();
  await expect(page.getByText('Excellent Deal')).toHaveCount(0);

  await page.getByTestId('results-restaurant-page').click();
  await expect(page.getByTestId('restaurant-be-first')).toBeVisible();

  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-row').first().click();
  await expect(page.getByTestId('restaurant-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('restaurant-bitter-scale-score')).toBeVisible();
  await expect(page.getByTestId('restaurant-bitter-breakdown')).toBeVisible();
  await expect(page.getByTestId('restaurant-crowd-score')).toBeVisible();

  await page.getByTestId('tab-map').click();
  await expect(page.getByTestId('map-bitter-scale').first()).toBeVisible();
});
