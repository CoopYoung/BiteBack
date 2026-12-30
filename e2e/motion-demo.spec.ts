import { expect, test } from '@playwright/test';

test('shows glass chrome, count-up hero stats, and the Discover segmented switch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-hero')).toBeVisible();
  await expect(page.getByTestId('home-hero-spend')).toBeVisible();
  await expect(page.getByTestId('aurora-backdrop')).toBeVisible();
  await expect(page.getByTestId('tab-bar-glass')).toBeVisible();
  await expect(page.getByTestId('tab-scan')).toBeVisible();
  await expect(page.getByTestId('home-hero').getByRole('button', { name: 'Scan receipt' })).toBeVisible();

  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-search-mode-restaurants')).toBeVisible();
  await expect(page.getByTestId('screen-header-glass')).toBeVisible();
  await page.getByTestId('discover-search-mode-dishes').click();
  await expect(page.getByTestId('discover-search')).toHaveAttribute(
    'aria-label',
    'Search dishes in this city',
  );
  await page.getByTestId('discover-search-mode-restaurants').click();
  await expect(page.getByTestId('discover-share-card')).toBeVisible();
  await expect(page.getByTestId('discover-share-dial')).toHaveAttribute(
    'aria-label',
    /Score \d+ out of 100, /,
  );
});
