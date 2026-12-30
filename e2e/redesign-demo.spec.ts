import { expect, test } from '@playwright/test';

test('shows the redesigned home, profile, and Bitter Scale dial in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
  await expect(page.getByTestId('home-avatar')).toBeVisible();
  await expect(page.getByTestId('home-avatar')).not.toContainText('(');
  await expect(page.getByTestId('tab-leaderboard')).toContainText('Ranks');
  await page.setViewportSize({ width: 360, height: 844 });
  await expect(page.getByTestId('tab-leaderboard')).toContainText('Ranks');
  await expect(page.getByTestId('tab-label-ranks')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('home-hero')).toBeVisible();
  await expect(page.getByTestId('home-hero-spend')).toBeVisible();
  await expect(page.getByTestId('home-hero-bitter')).toBeVisible();
  await expect(page.getByTestId('home-hero').getByRole('button', { name: 'Scan receipt' })).toBeVisible();

  await page.getByTestId('home-receipt-card').first().click();
  await expect(page.getByTestId('results-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale-score')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale-band')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale')).toHaveAttribute(
    'aria-label',
    /Score \d+ out of 100, /,
  );

  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-display-name')).toBeVisible();
  await expect(page.getByTestId('profile-avatar')).toBeVisible();
  await expect(page.getByTestId('profile-plan')).toBeVisible();
  await expect(page.getByTestId('profile-plan')).toBeVisible();
  await expect(page.getByText('Premium checkout is not available yet.')).toHaveCount(0);
  await expect(page.getByText('Go premium for more scans')).toHaveCount(0);
});
