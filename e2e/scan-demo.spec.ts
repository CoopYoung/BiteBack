import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const receiptImage = path.join(process.cwd(), 'assets/images/icon.png');

async function chooseGalleryPhoto(page: Page) {
  await page.evaluate(() => {
    const original = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function (event: Event) {
      if (
        this instanceof HTMLInputElement &&
        this.type === 'file' &&
        event.type === 'click'
      ) {
        return true;
      }
      return original.call(this, event);
    };
  });
  await page.getByTestId('scan-gallery-fallback').click();
  const fileInput = page.locator('input[type="file"]');
  await expect(fileInput).toBeAttached();
  await fileInput.setInputFiles(receiptImage);
}

function nextDialogMessage(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', (dialog) => {
      const text = dialog.message();
      void dialog.accept().then(() => resolve(text));
    });
  });
}

test('scans, reviews, and saves a demo receipt with estimated calories', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-privacy-note')).toBeVisible();
  await chooseGalleryPhoto(page);

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-restaurant')).toHaveValue('Sample Grill');
  await expect(page.getByTestId('results-city')).toHaveValue('Austin');
  await expect(page.getByText('2× Chicken Taco')).toBeVisible();
  await expect(page.getByText(/340 cal · estimated/)).toBeVisible();
  await expect(page.getByTestId('results-calories')).toHaveValue('560');
  await expect(page.getByTestId('results-parse-message')).toContainText('Estimated calories');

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
});
