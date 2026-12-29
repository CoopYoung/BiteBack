import { expect, test } from '@playwright/test';

test('opens Discover in demo mode and shows Go now, search, and a sparkline', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-city-label')).toBeVisible();
  await expect(page.getByTestId('discover-section-go_now')).toBeVisible();
  await expect(page.getByTestId('discover-section-avoid')).toBeVisible();
  await expect(page.getByTestId('discover-share-restaurant').first()).toHaveText('Crowd Kitchen (sample)');
  await expect(page.getByTestId('discover-sparkline-crowd kitchen (sample)').first()).toBeVisible();
  await expect(page.getByTestId('discover-share-card')).toBeVisible();
  await expect(page.getByTestId('discover-share-dial')).toBeVisible();
  await expect(page.getByTestId('discover-share-dial')).toHaveAttribute(
    'aria-label',
    /Score \d+ out of 100, /,
  );
  await expect(page.getByTestId('discover-share-dial-band')).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('discover-share-card-button').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('biteback-go-now.png');

  await page.getByTestId('discover-search').fill('Quiet');
  await expect(page.getByText('Quiet Gem (sample)')).toBeVisible();

  await page.getByTestId('discover-search-mode-dishes').click();
  await page.getByTestId('discover-search').fill('burrito');
  await expect(page.getByTestId('discover-dish-row').first()).toBeVisible();
  await expect(page.getByText('Chicken burrito (sample)').first()).toBeVisible();
  await expect(page.getByTestId('discover-dish-score').first()).toBeVisible();
  await page.getByTestId('discover-dish-row').first().click();
  await expect(page.getByTestId('dish-page-name')).toBeVisible();
  await expect(page.getByTestId('dish-bitter-scale')).toBeVisible();
});
