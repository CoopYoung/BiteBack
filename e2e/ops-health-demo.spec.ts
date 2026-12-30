import { expect, test } from '@playwright/test';

test('lets a demo moderator open app health and keeps it off a regular diner', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-moderation')).toHaveCount(0);

  await page.getByTestId('tab-profile').click();
  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
  await page.getByTestId('profile-signout').click();
  await expect(page.getByTestId('login-email')).toBeVisible();

  await page.getByTestId('login-email').fill('moderator@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-moderation').click();
  await expect(page.getByTestId('moderation-health-link')).toBeVisible();
  await page.getByTestId('moderation-health-link').click();
  await expect(page.getByTestId('ops-health-list')).toBeVisible();
  await expect(page.getByText('412 of 2000')).toBeVisible();
  await expect(page.getByTestId('ops-health-precheck')).toBeVisible();
  await expect(page.getByText('Retakes saved')).toBeVisible();
  await page.getByTestId('ops-health-period-24h').click();
  await expect(page.getByTestId('ops-health-list')).toBeVisible();
  await page.getByTestId('ops-health-queue-appeals').click();
  await expect(page.getByTestId('appeals-queue')).toBeVisible();
});
