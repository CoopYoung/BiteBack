import { expect, test } from '@playwright/test';

async function signInDemo(page: import('@playwright/test').Page) {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

test('opens the demo paywall from Profile and never charges', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('profile-plan-note')).toHaveText('Upgrade to Premium');
  await page.getByTestId('profile-premium').click();
  await expect(page.getByTestId('paywall-demo')).toBeVisible();
  await expect(page.getByTestId('paywall-package-monthly')).toBeVisible();
  await expect(page.getByTestId('paywall-package-annual')).toBeVisible();
  await expect(page.getByTestId('paywall-benefit').filter({ hasText: '100 receipt scans a day' })).toBeVisible();
  await expect(page.getByTestId('paywall-benefit').filter({ hasText: '10 crowd picks' })).toBeVisible();
  await expect(page.getByTestId('paywall-restore')).toBeVisible();
  await expect(page.getByTestId('paywall-manage')).toBeVisible();
  await expect(page.getByTestId('paywall-autorenew')).toBeVisible();
  await page.getByTestId('paywall-terms').click();
  await expect(page.getByTestId('terms-screen')).toBeVisible();
  await page.getByTestId('terms-back').click();
  await page.getByTestId('profile-premium').click();
  await page.getByTestId('paywall-privacy').click();
  await expect(page.getByTestId('privacy-screen')).toBeVisible();
  await page.getByTestId('privacy-back').click();
  await page.getByTestId('profile-premium').click();
  await page.getByTestId('paywall-subscribe').click();
  await expect(page.getByTestId('paywall-success')).toBeVisible();
  await page.getByTestId('paywall-back').click();
  await expect(page.getByTestId('profile-plan')).toHaveText('Premium');
});

test('opens the paywall from picks and the scan limit', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('home-picks').click();
  await page.getByTestId('picks-premium-link').click();
  await expect(page.getByTestId('paywall-subscribe')).toBeVisible();
  await page.getByTestId('paywall-back').click();

  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scans-used', '10'));
  await page.getByTestId('tab-scan').click();
  await page.getByTestId('scan-premium-link').click();
  await expect(page.getByTestId('paywall-lead')).toBeVisible();
});
