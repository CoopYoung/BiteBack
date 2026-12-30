import { expect, test } from '@playwright/test';

test('shows push permission state and push toggles in demo notification settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-notifications').click();
  await page.getByTestId('notifications-settings').click();
  await expect(page.getByText('Notification settings')).toBeVisible();
  await expect(page.getByTestId('push-permission-card')).toBeVisible();
  await expect(page.getByTestId('push-permission-state')).toContainText('Demo mode');
  await expect(page.getByTestId('notify-push-saved').locator('input')).toBeChecked();
  await expect(page.getByTestId('notify-push-likes').locator('input')).not.toBeChecked();
  await expect(page.getByTestId('notify-push-go').locator('input')).toBeChecked();
  expect((await page.getByTestId('notify-push-saved-row').boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByText('Bitter Scale')).toHaveCount(0);

  await page.getByTestId('notify-push-saved-row').click({ position: { x: 30, y: 30 } });
  await expect(page.getByTestId('notify-push-saved').locator('input')).not.toBeChecked();
});
