import { expect, test } from '@playwright/test';

test('appeals a hidden review and lets a demo moderator restore it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-notifications').click();
  await expect(
    page.getByText('Your review of Crowd Kitchen (sample) was hidden for spam. You can appeal.'),
  ).toBeVisible();
  await page.getByTestId('notification-row').first().click();
  await expect(page.getByTestId('appeal-reason')).toBeVisible();
  await page.getByTestId('appeal-reason').fill('This was a real lunch visit.');
  await page.getByTestId('appeal-submit').click();
  await expect(page.getByTestId('appeal-existing')).toHaveText('Your appeal is waiting for review.');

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
  await expect(page.getByTestId('profile-appeals')).toBeVisible();
  await page.getByTestId('profile-appeals').click();
  await expect(page.getByTestId('appeals-queue')).toBeVisible();
  await expect(page.getByTestId('appeal-preview').first()).toBeVisible();
  await page.getByTestId('appeal-restore').first().click();
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-moderation-log').click();
  await expect(page.getByTestId('moderation-log-list')).toBeVisible();
  await page.getByTestId('log-filter-action-appeal_restore').click();
  await expect(page.getByText('Appeal restored · appeal')).toBeVisible();
});
