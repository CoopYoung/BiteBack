import { expect, test } from '@playwright/test';

test('opens sample notifications, settings, and mark all as read in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
  await expect(page.getByTestId('home-notification-count')).not.toHaveText('0');

  await page.getByTestId('home-notifications').click();
  await expect(page.getByText('Sam (sample) and 1 other liked your score')).toBeVisible();
  await expect(page.getByTestId('notifications-unread-count')).toBeVisible();

  await page.getByTestId('notifications-settings').click();
  await expect(page.getByText('Notification settings')).toBeVisible();
  const likes = page.getByTestId('notify-pref-likes-row');
  const likesSwitch = page.getByRole('switch', { name: 'Likes', exact: true }).and(page.locator('input'));
  await expect(likesSwitch).toBeChecked();
  await likes.click({ position: { x: 30, y: 30 } });
  await expect(likesSwitch).not.toBeChecked();
  expect((await likes.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('notification-settings-back').click();
  await expect(page).toHaveURL(/\/notifications$/);

  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-notification-settings').click();
  await expect(likesSwitch).not.toBeChecked();
  await page.getByTestId('notification-settings-back').click();
  await expect(page).toHaveURL(/\/profile$/);
  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-notifications').click();

  await page.getByTestId('notifications-mark-all').click();
  await expect(page.getByTestId('notifications-unread-count')).toHaveCount(0);

  await expect(page.getByText('Your review of Crowd Kitchen (sample) was hidden for spam. You can appeal.')).toBeVisible();
});
