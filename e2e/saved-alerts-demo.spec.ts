import { expect, test } from '@playwright/test';

test('opens saved-item alerts and the saved dishes list in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-notifications').click();
  await expect(page.getByText('Sample Burger (sample) moved to Solid')).toBeVisible();
  await expect(page.getByText('Chicken burrito (sample) at Crowd Kitchen (sample) moved to Sweet deal')).toBeVisible();
  await page.getByText('Chicken burrito (sample) at Crowd Kitchen (sample) moved to Sweet deal').click();
  await expect(page.getByTestId('dish-page-name')).toHaveText('Chicken burrito (sample)');

  await page.getByTestId('dish-back').click();
  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-dish-favorite')).toBeVisible();
  await page.getByTestId('profile-notification-settings').click();
  await expect(page.getByTestId('notify-pref-saved')).toBeVisible();
  await expect(
    page.getByRole('switch', { name: 'Saved restaurant and dish changes', exact: true }).and(page.locator('input')),
  ).toBeChecked();
});
