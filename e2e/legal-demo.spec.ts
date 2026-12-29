import { expect, test } from '@playwright/test';

test('opens About and legal screens from Profile in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-delete')).toBeVisible();

  await page.getByTestId('profile-about').click();
  await expect(page.getByTestId('about-screen')).toBeVisible();
  await expect(page.getByTestId('about-version')).toContainText('Version');
  await page.getByTestId('about-back').click();

  await page.getByTestId('profile-privacy').click();
  await expect(page.getByTestId('privacy-screen')).toBeVisible();
  await page.getByTestId('privacy-back').click();

  await expect(page.getByTestId('profile-delete')).toBeVisible();
});
