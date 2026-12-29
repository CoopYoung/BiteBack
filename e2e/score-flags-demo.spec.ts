import { expect, test } from '@playwright/test';

test('lets a demo moderator review a rating burst and still shows Bitter Scale scores', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-receipt-card').first().click();
  await expect(page.getByTestId('results-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale-score')).toBeVisible();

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
  await expect(page.getByTestId('moderation-score-flags')).toBeVisible();
  await expect(page.getByText('Crowd Kitchen (sample), Austin')).toBeVisible();
  await page.getByTestId('moderation-score-clear').click();
  await expect(page.getByTestId('moderation-score-flags')).toHaveCount(0);
});
