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

async function signInDemo(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

test('scans a demo receipt, reviews estimated calories, and saves', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-remaining')).toContainText('scans left today');
  await chooseGalleryPhoto(page);

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-restaurant')).toHaveValue('Sample Grill');
  await expect(page.getByText('1× Demo Burger')).toBeVisible();
  await expect(page.getByText('Estimated from USDA').first()).toBeVisible();
  await expect(page.getByTestId('results-photo-missing')).toHaveCount(0);
  await expect(page.getByTestId('results-calories')).toHaveValue('1120');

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

test('falls back to manual entry when a demo scan cannot read the photo', async ({ page }) => {
  await signInDemo(page);
  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scan-fail', '1'));
  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-scan-fallback')).toContainText(
    'This photo could not be read. Enter the details below.',
  );
  await page.getByTestId('results-restaurant').fill('Manual Grill');
  await page.getByTestId('results-city').fill('Austin');
  await page.getByTestId('results-subtotal').fill('7');
  await page.getByTestId('results-tax').fill('1');
  await page.getByTestId('results-tip').fill('0');
  await page.getByTestId('results-total').fill('8');
  await page.getByTestId('results-item-name').fill('Manual Burger');
  await page.getByTestId('results-item-price').fill('7');
  await page.getByTestId('results-item-quantity').fill('1');
  await page.getByTestId('results-item-calories').fill('700');
  await page.getByTestId('results-add-item').click();
  await expect(page.getByTestId('results-calorie-source-item-1')).toHaveText('Manual');
  await page.getByTestId('results-calories').fill('700');

  const saved = nextDialogMessage(page);
  await page.getByTestId('results-save').click();
  expect(await saved).toContain('Receipt saved');
});

test('asks the diner to confirm a date the demo scan could not verify', async ({ page }) => {
  await signInDemo(page);
  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scan-date-check', '1'));
  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-date-check')).toContainText('Check the date');
  await page.getByTestId('results-confirm-date').click();
  await expect(page.getByTestId('results-date-check')).toHaveCount(0);
});

test('warns when a demo scan has low extraction confidence', async ({ page }) => {
  await signInDemo(page);
  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scan-low-confidence', '1'));
  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-extraction-warning')).toContainText('Check the items, or retake the photo');
  await expect(page.getByTestId('results-retake-photo')).toBeVisible();
});

test('blocks a demo scan when no scans remain', async ({ page }) => {
  await signInDemo(page);
  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scans-used', '10'));
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-remaining')).toContainText('0 scans left today');
  await expect(page.getByTestId('scan-limit')).toBeVisible();
  await expect(page.getByTestId('scan-premium-link')).toBeVisible();
  await expect(page.getByTestId('scan-gallery-fallback')).toBeDisabled();
  await expect(page.getByText('Review receipt')).toHaveCount(0);
  await expect(page.getByTestId('scan-limit')).toBeVisible();
});

test('allows manual entry and saving after the daily scan limit', async ({ page }) => {
  await signInDemo(page);
  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);
  await expect(page.getByTestId('results-restaurant')).toHaveValue('Sample Grill');

  await page.evaluate(() => sessionStorage.setItem('biteback-demo-scans-used', '10'));
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-gallery-fallback')).toBeDisabled();
  await page.getByTestId('scan-manual-entry').click();

  await expect(page.getByText('Review receipt')).toBeVisible();
  await expect(page.getByTestId('results-restaurant')).toHaveValue('');
  await expect(page.getByText('1× Demo Burger')).toHaveCount(0);
  await expect(page.getByTestId('results-photo-missing')).toHaveCount(0);

  await page.getByTestId('results-restaurant').fill('Hand Entered Diner');
  await page.getByTestId('results-city').fill('Austin');
  await page.getByTestId('results-subtotal').fill('7');
  await page.getByTestId('results-tax').fill('1');
  await page.getByTestId('results-tip').fill('0');
  await page.getByTestId('results-total').fill('8');
  await page.getByTestId('results-calories').fill('700');
  const saved = nextDialogMessage(page);
  await page.getByTestId('results-save').click();
  expect(await saved).toContain('Receipt saved');
  await expect(page.getByText('Review receipt')).toHaveCount(0);
  await expect(page.getByText('Hand Entered Diner').first()).toBeVisible();
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('scan-remaining')).toContainText('0 scans left today');
});
