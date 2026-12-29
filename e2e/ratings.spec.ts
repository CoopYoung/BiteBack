import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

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

test('rates a saved meal and shows chips on the restaurant page', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const username = `rater${stamp}`.slice(0, 20);
  const email = `${username}@biteback.test`;
  const password = 'password123';
  const restaurant = `Rating House ${stamp}`;

  await page.goto('/');
  await page.getByText('Sign up', { exact: true }).click();
  await page.getByTestId('signup-username').fill(username);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill(password);
  await page.getByTestId('signup-confirm').fill(password);
  await page.getByTestId('signup-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toHaveText(username);

  await page.getByTestId('tab-scan').click();
  await chooseGalleryPhoto(page);
  await expect(page.getByText('Review receipt')).toBeVisible();
  await page.getByTestId('results-restaurant').fill(restaurant);
  await page.getByTestId('results-city').fill('Austin');
  await page.getByTestId('results-subtotal').fill('8');
  await page.getByTestId('results-total').fill('8');
  await page.getByTestId('results-calories').fill('800');
  await page.getByTestId('results-item-name').fill('House Bowl');
  await page.getByTestId('results-item-price').fill('8');
  await page.getByTestId('results-item-quantity').fill('1');
  await page.getByTestId('results-item-calories').fill('800');
  await page.getByTestId('results-add-item').click();

  const saved = nextDialogMessage(page);
  await page.getByTestId('results-save').click();
  expect(await saved).toContain('Receipt saved');

  await expect(page.getByTestId('meal-rating-card')).toBeVisible();
  await page.getByTestId('meal-rating-taste-5').click();
  await page.getByTestId('meal-rating-quality-4').click();
  await page.getByTestId('meal-rating-portion-3').click();
  await page.getByTestId('meal-rating-again').click();
  await page.getByTestId('meal-rating-save').click();
  await expect(page.getByTestId('meal-rating-saved')).toBeVisible();
  await expect(page.getByTestId('results-bitter-scale')).toBeVisible();

  await page.getByTestId('results-restaurant-page').click();
  await expect(page.getByTestId('restaurant-page-name')).toHaveText(restaurant);
  await expect(page.getByTestId('restaurant-bitter-scale')).toBeVisible();
  await expect(page.getByTestId('restaurant-bitter-breakdown')).toBeVisible();
  await expect(page.getByTestId('restaurant-rating-chips')).toBeVisible();
  await expect(page.getByText('Taste 5.0')).toBeVisible();
  await expect(page.getByText('Quality 4.0')).toBeVisible();
  await expect(page.getByText('Portion 3.0')).toBeVisible();
  await expect(page.getByText('100% would order again')).toBeVisible();
  await expect(page.getByText('1 rating')).toBeVisible();
});
