import { expect, test } from '@playwright/test';

test('switches leaderboard scopes and boards in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('tab-leaderboard').click();
  await expect(page.getByText('Leaderboard', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('leaderboard-scope-city')).toBeVisible();
  await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Ada (sample)' })).toBeVisible();
  await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Riley (sample)' })).toHaveCount(0);
  await expect(page.getByTestId('leaderboard-own-rank')).toBeVisible();

  await page.getByTestId('leaderboard-scope-global').click();
  await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Riley (sample)' })).toBeVisible();

  await page.getByTestId('leaderboard-scope-country').click();
  await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Sam (sample)' })).toBeVisible();

  await page.getByTestId('leaderboard-board-restaurants').click();
  await expect(page.getByTestId('leaderboard-restaurant-name').first()).toBeVisible();

  await page.getByTestId('leaderboard-scope-city').click();
  await expect(page.getByTestId('leaderboard-restaurant-name').filter({ hasText: 'Crowd Kitchen (sample)' })).toBeVisible();
  await expect(page.getByTestId('leaderboard-restaurant-name').filter({ hasText: 'Windy Tacos (sample)' })).toHaveCount(0);

  await page.getByTestId('leaderboard-period-weekly').click();
  await expect(page.getByTestId('leaderboard-board-restaurants')).toBeVisible();
});
