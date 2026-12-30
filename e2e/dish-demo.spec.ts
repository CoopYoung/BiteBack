import { expect, test } from '@playwright/test';

test('opens a sample chicken burrito dish from Discover and the restaurant page', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-search-mode-dishes').click();
  await page.getByTestId('discover-search').fill('burrito');
  await expect(page.getByTestId('discover-dish-row').first()).toBeVisible();
  await page.getByTestId('discover-dish-row').first().click();

  await expect(page.getByTestId('dish-page-name')).toHaveText(/Chicken burrito\s+\(sample\)/);
  await expect(page.getByTestId('dish-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('dish-bitter-scale-band')).toBeVisible();
  await expect(page.getByTestId('dish-bitter-scale')).toHaveAttribute(
    'aria-label',
    /Score \d+ out of 100, /,
  );
  await expect(page.getByTestId('dish-score-glass')).toBeVisible();
  await expect(page.getByTestId('dish-typical-price')).toBeVisible();
  await expect(page.getByTestId('dish-price-trend')).toBeVisible();
  await expect(page.getByTestId('dish-sample-count')).toBeVisible();
  await expect(page.getByTestId('dish-similar-row').first()).toBeVisible();

  await page.getByTestId('dish-back').click();
  await expect(page).toHaveURL(/\/discover/);
  await page.getByTestId('discover-dish-row').first().click();

  await page.getByTestId('dish-restaurant-link').click();
  await expect(page.getByTestId('restaurant-page-name')).toBeVisible();
  await page.getByTestId('restaurant-item-chicken burrito (sample)').click();
  await expect(page.getByTestId('dish-page-name')).toHaveText(/Chicken burrito\s+\(sample\)/);
  await page.getByTestId('dish-back').click();
  await expect(page.getByTestId('restaurant-page-name')).toBeVisible();
  await expect(page).toHaveURL(/\/restaurant/);
});
