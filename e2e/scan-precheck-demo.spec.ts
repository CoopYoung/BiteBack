import { expect, test } from '@playwright/test';
import { chooseAndScanGalleryPhoto, chooseGalleryPhoto, syntheticBlurryJpeg } from './scan-photo';

async function signInDemo(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

test('shows photo tips, preview, and a retake prompt for a blurry receipt', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-photo-tips')).toBeVisible();
  await expect(page.getByText('Include the top and date')).toBeVisible();

  await chooseGalleryPhoto(page, syntheticBlurryJpeg());
  await expect(page.getByTestId('scan-precheck-warning')).toBeVisible();
  await expect(page.getByTestId('scan-preview-use-anyway')).toBeVisible();
  await page.getByTestId('scan-preview-retake').click();
  await expect(page.getByTestId('scan-gallery-fallback')).toBeVisible();

  await chooseAndScanGalleryPhoto(page);
  await expect(page.getByText('Review receipt')).toBeVisible();
});
