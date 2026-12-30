import { expect, test } from '@playwright/test';

test('demo discover still shows scored restaurants', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-city-label')).toBeVisible();
  await expect(page.getByTestId('discover-section-go_now')).toBeVisible();
  await expect(page.getByTestId('discover-share-restaurant').first()).toBeVisible();
});
