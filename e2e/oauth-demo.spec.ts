import { expect, test } from '@playwright/test';

test('shows Apple and Google on login and signup without signing in for real', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await expect(page.getByTestId('login-apple')).toBeVisible();
  await expect(page.getByTestId('login-google')).toBeVisible();

  const apple = page.getByTestId('login-apple');
  const google = page.getByTestId('login-google');
  const appleBox = await apple.boundingBox();
  const googleBox = await google.boundingBox();
  expect(appleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(googleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect((appleBox?.y ?? 0) <= (googleBox?.y ?? 0)).toBe(true);

  await apple.click();
  await expect(page.getByTestId('login-error')).toHaveText(
    'Sample session does not sign in with Apple or Google.',
  );
  await expect(page.getByTestId('login-email')).toBeVisible();

  await page.getByRole('link', { name: 'Sign up' }).click();
  await expect(page.getByTestId('signup-username')).toBeVisible();
  await expect(page.getByTestId('signup-apple')).toBeVisible();
  await expect(page.getByTestId('signup-google')).toBeVisible();
  await page.getByTestId('signup-google').click();
  await expect(page.getByTestId('signup-error')).toHaveText(
    'Sample session does not sign in with Apple or Google.',
  );
});

test('fits social buttons on a 320-wide login screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('login-apple')).toBeVisible();
  await expect(page.getByTestId('login-google')).toBeVisible();
  const apple = await page.getByTestId('login-apple').boundingBox();
  expect(apple?.width ?? 0).toBeLessThanOrEqual(320);
});
