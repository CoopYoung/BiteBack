import { expect, test } from '@playwright/test';

test('uses the demo location for Near me and the map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-near-me').click();
  await expect(page.getByTestId('discover-nearby-row').first()).toBeVisible();
  await expect(page.getByTestId('discover-nearby-distance').first()).toContainText(/km|m/);
  await page.getByTestId('discover-nearby-row').first().click();
  await expect(page.getByTestId('restaurant-page-name')).toBeVisible();

  await page.getByTestId('tab-map').click();
  await expect(page.getByTestId('map-city')).toBeVisible();
  await expect(page.getByTestId('restaurant-spot-name').first()).toBeVisible();
});
