import { expect, test } from '@playwright/test';

test('compares restaurants in demo mode and keeps meal compare working', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-see-history').click();
  await page.getByTestId('history-compare').click();
  await expect(page.getByTestId('compare-meal').first()).toBeVisible();
  await page.getByTestId('compare-meal').nth(0).click();
  await page.getByTestId('compare-meal').nth(1).click();
  await expect(page.getByTestId('compare-result')).toBeVisible();

  await page.getByTestId('compare-mode-restaurants').click();
  await expect(page.getByTestId('compare-restaurant-hint')).toBeVisible();
  await page.getByTestId('compare-source-search').click();
  await page.getByTestId('compare-search-city').fill('Austin');
  await page.getByTestId('compare-search').fill('Crowd');
  await expect(page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Crowd Kitchen (sample)' })).toBeVisible();
  await page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Crowd Kitchen (sample)' }).click();
  await page.getByTestId('compare-search').fill('Quiet');
  await expect(page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Quiet Gem (sample)' })).toBeVisible();
  await page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Quiet Gem (sample)' }).click();
  await expect(page.getByTestId('compare-restaurant-result')).toBeVisible();
  await expect(page.getByTestId('compare-restaurant-city').first()).toHaveText('Austin');
  await expect(page.getByTestId('compare-shared-dish').first()).toBeVisible();
  await expect(page.getByText('Bitter Scale')).toHaveCount(0);
  await expect(page).toHaveURL(/mode=restaurants/);
  await expect(page).toHaveURL(/r1=/);
  await expect(page).toHaveURL(/r2=/);

  await page.getByTestId('compare-back').click();
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-favorite-compare').click();
  await expect(page.getByTestId('compare-restaurant-selected')).toBeVisible();
  await expect(page.getByTestId('compare-restaurant-selected')).toContainText('Sample Burger (sample)');
});
