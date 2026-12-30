import { expect, test } from '@playwright/test';

test('posts a Go verdict in demo mode and shows the restaurant tally', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-section-friends')).toBeVisible();
  await expect(page.getByTestId('discover-friends-row')).toBeVisible();
  await page.getByTestId('discover-friends-row').click();

  await expect(page.getByTestId('restaurant-page-name')).toHaveText(/Crowd Kitchen\s+\(sample\)/);
  await expect(page.getByTestId('verdict-tally')).toHaveText('1 Go, 1 Avoid, 50% Go');
  await page.getByTestId('verdict-note').fill('Back again');
  await page.getByTestId('verdict-go').click();
  await expect(page.getByTestId('verdict-mine')).toHaveText('Your verdict: Go');
  await expect(page.getByTestId('verdict-tally')).toHaveText('2 Go, 1 Avoid, 67% Go');
});
