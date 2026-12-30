import { expect, test, type Page } from '@playwright/test';
import { chooseAndScanGalleryPhoto } from './scan-photo';

async function signInDemo(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

function nextDialogMessage(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', (dialog) => {
      const text = dialog.message();
      void dialog.accept().then(() => resolve(text));
    });
  });
}

test('shows sparse Boise progress, editor picks, and a first-scan note', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-city-boise')).toBeVisible();
  await page.getByTestId('discover-city-boise').click();
  await expect(page.getByTestId('discover-empty-data')).toBeVisible();
  await expect(page.getByTestId('discover-empty-data-scans')).toBeVisible();
  await expect(page.getByTestId('discover-empty-data-invite')).toBeVisible();
  await expect(page.getByText("Editor's picks")).toBeVisible();
  await expect(page.getByText('Local Table (sample)')).toBeVisible();
  await expect(page.getByTestId('discover-empty-data-fallback-austin')).toBeVisible();
  await expect(page.getByText('Bitter Scale')).toHaveCount(0);

  await page.getByTestId('discover-empty-data-fallback-austin').click();
  await expect(page.getByTestId('discover-section-go_now')).toBeVisible();

  await page.getByTestId('tab-scan').click();
  await chooseAndScanGalleryPhoto(page);
  await expect(page.getByText('Review receipt')).toBeVisible();
  await page.getByTestId('results-city').fill('Boise');
  const saved = nextDialogMessage(page);
  await page.getByTestId('results-save').click();
  const warning = page.getByTestId('results-duplicate-warning');
  const sawWarning = await warning
    .waitFor({ state: 'visible', timeout: 2500 })
    .then(() => true)
    .catch(() => false);
  if (sawWarning) {
    await page.getByTestId('results-duplicate-save-anyway').click();
  }
  expect(await saved).toContain('Receipt saved');
  await expect(page.getByTestId('first-city-scan')).toBeVisible();
  await expect(page.getByTestId('first-city-scan-body')).toContainText('first scored scan');
});

test('keeps the whole cold-start Discover content reachable at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signInDemo(page);
  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-city-boise').click();
  await expect(page.getByTestId('discover-empty-data')).toBeVisible();

  const global = page.getByTestId('discover-empty-data-global');
  await global.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect(global).toBeInViewport();
  const reachable = await global.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return top != null && (element === top || element.contains(top));
  });
  expect(reachable).toBe(true);

  await global.click();
  await expect(page.getByTestId('leaderboard-scope-global')).toBeVisible();
});
