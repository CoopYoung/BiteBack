import { expect, test } from '@playwright/test';

test('exports sample account data from Profile in demo mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  const downloads: string[] = [];
  page.on('download', (download) => {
    downloads.push(download.suggestedFilename());
  });

  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profile-export').click();
  await expect(page.getByTestId('profile-export-success')).toBeVisible();
  await expect.poll(() => downloads).toEqual(
    expect.arrayContaining(['biteback-export.json', 'biteback-receipts.csv']),
  );
});
