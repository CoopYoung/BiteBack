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

test('queues a demo receipt while offline and syncs it when the network returns', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));

  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);
  await expect(page.getByText('Review receipt')).toBeVisible();

  await page.getByTestId('results-restaurant').fill('Offline Grill');
  await page.getByTestId('results-city').fill('Austin');
  await page.getByTestId('results-date').fill('2026-12-28');
  await page.getByTestId('results-subtotal').fill('7');
  await page.getByTestId('results-tax').fill('1');
  await page.getByTestId('results-tip').fill('0');
  await page.getByTestId('results-total').fill('8');
  await page.getByTestId('results-item-name').fill('Offline Burger');
  await page.getByTestId('results-item-price').fill('7');
  await page.getByTestId('results-item-quantity').fill('1');
  await page.getByTestId('results-item-calories').fill('1600');
  await page.getByTestId('results-add-item').click();
  await page.getByTestId('results-calories').fill('1600');

  const confirmMismatch = page.getByTestId('results-confirm-mismatch');
  if (await confirmMismatch.isVisible().catch(() => false)) {
    await confirmMismatch.click();
  }

  const queued = nextDialogMessage(page);
  await page.getByTestId('results-save').click();
  expect(await queued).toContain('Pending sync');

  await expect(page.getByTestId('history-pending-card')).toBeVisible();
  await expect(page.getByTestId('history-pending-badge')).toHaveText('Pending sync');
  await expect(page.getByTestId('history-pending-name')).toHaveText('Offline Grill');
  await expect(page.getByTestId('pending-sync-banner')).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect(page.getByTestId('history-pending-card')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('pending-sync-banner')).toHaveCount(0);
  await expect(page.getByTestId('history-receipt-name').filter({ hasText: 'Offline Grill' })).toBeVisible();
  await page.getByTestId('history-receipt-card').filter({ hasText: 'Offline Grill' }).click();
  await expect(page.getByText('1× Offline Burger')).toBeVisible();
  await expect(page.getByTestId('results-view-date')).toHaveText('Dec 28, 2026');
});
