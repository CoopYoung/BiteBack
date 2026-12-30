import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { skipOnboardingIfShown } from './skip-onboarding';

const receiptImage = path.join(process.cwd(), 'assets/images/icon.png');

async function openTab(page: Page, testId: string) {
  await page.getByTestId(testId).click();
}

async function chooseGalleryPhoto(page: Page) {
  // expo-image-picker opens a file input with an untrusted click, which
  // headless Chromium cancels immediately. Keep the input mounted and
  // assign the fixture file ourselves.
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

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await skipOnboardingIfShown(page);
  await expect(page.getByTestId('home-username')).toBeVisible();
}

/** Accept the next window.alert/confirm and return its text. Register before the click. */
function nextDialogMessage(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once('dialog', (dialog) => {
      const text = dialog.message();
      void dialog.accept().then(() => resolve(text));
    });
  });
}

/**
 * Save the open receipt. Later scans reuse the same gallery fixture, so a
 * photo-hash warning can appear. Those tests keep the extra copy.
 */
async function confirmPrintedTotalIfNeeded(page: Page) {
  const confirm = page.getByTestId('results-confirm-mismatch');
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.click();
  }
}

async function saveAndAccept(page: Page, expected = 'Receipt saved') {
  await confirmPrintedTotalIfNeeded(page);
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
  expect(await saved).toContain(expected);
  await expect(page.getByTestId('meal-rating-card')).toBeVisible();
  await page.getByTestId('tab-home').click();
}

test.describe.configure({ mode: 'serial' });

test.describe('signed-in diner', () => {
  const stamp = Date.now().toString(36);
  const username = `diner${stamp}`.slice(0, 20);
  const email = `${username}@biteback.test`;
  const password = 'password123';

  test('signs up and lands on the home tab', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await page.getByTestId('login-forgot').click();
    await page.getByTestId('reset-email').fill(email);
    await page.getByTestId('reset-submit').click();
    await expect(page.getByTestId('reset-sent')).toHaveText(
      'If that email has an account, we sent a reset link.',
    );
    await page.getByTestId('reset-back').click();
    await expect(page.getByTestId('login-email')).toBeVisible();
    await page.getByText('Sign up', { exact: true }).click();

    await page.getByTestId('signup-username').fill(username);
    await page.getByTestId('signup-email').fill(email);
    await page.getByTestId('signup-password').fill(password);
    await page.getByTestId('signup-confirm').fill(password);
    await page.getByTestId('signup-submit').click();
    await skipOnboardingIfShown(page);

    await expect(page.getByTestId('home-username')).toHaveText(username);
  });

  test('saves a gallery receipt and shows it on home', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);

    await expect(page.getByText('Review receipt')).toBeVisible();
    await expect(page.getByTestId('results-receipt-image')).toBeVisible();
    await expect(page.getByTestId('results-photo-missing')).toHaveCount(0);
    const validation = nextDialogMessage(page);
    await page.getByTestId('results-save').click();
    expect(await validation).toContain('Enter a restaurant name');

    await page.getByTestId('results-restaurant').fill('Galery Grill');
    await page.getByTestId('results-restaurant').fill('Gallery Grill');
    await page.getByTestId('results-city').fill('Austin');
    await page.getByTestId('results-subtotal').fill('7');
    await page.getByTestId('results-tax').fill('1');
    await page.getByTestId('results-tip').fill('0');
    await page.getByTestId('results-total').fill('8');
    await page.getByTestId('results-item-name').fill('Burger');
    await page.getByTestId('results-item-price').fill('7');
    await page.getByTestId('results-item-quantity').fill('1');
    await page.getByTestId('results-item-calories').fill('1600');
    await page.getByTestId('results-add-item').click();
    await expect(page.getByText('1× Burger')).toBeVisible();
    await page.getByTestId('results-edit-item-item-1').click();
    await page.getByTestId('results-item-name').fill('Gallery Burger');
    await page.getByTestId('results-add-item').click();
    await expect(page.getByText('1× Gallery Burger')).toBeVisible();
    await page.getByTestId('results-calories').fill('1600');
    await expect(page.getByText('calories per dollar', { exact: true })).toBeVisible();
    const saved = nextDialogMessage(page);
    await page.getByTestId('results-save').click();
    expect(await saved).toContain('Receipt saved');
    await expect(page.getByTestId('meal-rating-card')).toBeVisible();
    await page.getByTestId('tab-home').click();

    await expect(page.getByTestId('home-receipt-name')).toHaveText('Gallery Grill');
    await page.getByTestId('home-receipt-card').click();
    await page.getByTestId('results-restaurant-page').click();
    await expect(page.getByTestId('restaurant-page-name')).toHaveText('Gallery Grill');
    await page.getByTestId('restaurant-favorite').click();
    await expect(page.getByTestId('restaurant-favorite')).toHaveText('Saved');
    await expect(page.getByTestId('restaurant-crowd-score')).toHaveText('200');
    await expect(page.getByTestId('restaurant-visit-score')).toHaveText('200');
    const restaurantPage = page.getByTestId('restaurant-page');
    const reviewSummary = restaurantPage.getByTestId('reviews-summary');
    await expect(reviewSummary).toBeVisible();
    if ((await reviewSummary.textContent()) === 'No reviews yet. Be the first.') {
      await restaurantPage.getByTestId('review-star-5').click();
      await restaurantPage.getByTestId('review-body').fill('Worth the scan');
      await restaurantPage.getByTestId('review-submit').click();
    }
    await expect(reviewSummary).toHaveText('5.0 average, 1 review.');
    await expect(restaurantPage.getByTestId('reviews-distribution')).toContainText('5: 1');
    await page.getByTestId('restaurant-back').click();
    const storedPhoto = page.getByTestId('results-receipt-image');
    await expect(storedPhoto).toBeVisible();
    await expect
      .poll(async () =>
        storedPhoto.evaluate((element) => {
          const image =
            element instanceof HTMLImageElement ? element : element.querySelector('img');
          return image?.getAttribute('src') ?? '';
        })
      )
      .toMatch(/original\.(jpg|png|webp)/);
  });

  test('shows the shared meal score on the home feed', async ({ page }) => {
    await signIn(page, email, password);
    await page.getByTestId('home-receipt-card').click();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => undefined,
      });
    });
    const posted = page.waitForResponse(
      (response) =>
        response.url().includes('/rest/v1/posts') &&
        response.request().method() === 'POST' &&
        response.ok(),
    );
    await page.getByTestId('results-share').click();
    await posted;
    await openTab(page, 'tab-home');
    await expect(page.getByTestId('home-post-score').first()).toHaveText('200 cal/$');
    await expect(page.getByTestId('home-post-likes').first()).toHaveText('0');
    await page.getByTestId('home-post-like').first().click();
    await expect(page.getByTestId('home-post-likes').first()).toHaveText('1');
    await expect(page.getByTestId('home-post-like').first()).toContainText('Liked');
    await page.getByTestId('home-post-like').first().click();
    await expect(page.getByTestId('home-post-likes').first()).toHaveText('0');
    await expect(page.getByTestId('home-post-author').first()).toHaveText(username);
    await page.getByTestId('home-post-author-link').first().click();
    await expect(page.getByTestId('diner-name')).toHaveText(username);
    await expect(page.getByTestId('diner-score')).toHaveText('200');
    await expect(page.getByTestId('diner-follow')).toHaveCount(0);
    await page.getByTestId('diner-back').click();
    await page.getByTestId('home-picks').click();
    await expect(page.getByTestId('picks-note')).toBeVisible();
    await expect(page.getByTestId('picks-limit')).toHaveText('Free plan shows up to 3.');
    await page.getByTestId('picks-back').click();
    await page.getByTestId('home-notifications').click();
    await expect(page.getByTestId('notifications-back')).toBeVisible();
    const emptyNotes = page.getByTestId('notifications-empty');
    const trendNote = page.getByText('Score changed at Gallery Grill');
    await expect(emptyNotes.or(trendNote)).toBeVisible();
    await page.getByTestId('notifications-back').click();
    await page.getByTestId('home-post-comments').first().click();
    await page.getByTestId('home-comment-input').fill('Worth it');
    await page.getByTestId('home-comment-send').click();
    await expect(page.getByTestId('home-comment')).toContainText('Worth it');
    await expect(page.getByTestId('home-post-comment-count').first()).toHaveText('1');
    await page.getByTestId('home-comment-delete').click();
    await expect(page.getByTestId('home-post-comment-count').first()).toHaveText('0');
    await page.getByTestId('home-feed-following').click();
    await expect(page.getByTestId('home-feed-empty')).toHaveText('Follow a diner to see their scores');
    await page.getByTestId('home-feed-everyone').click();
    await expect(page.getByTestId('home-post-score').first()).toHaveText('200 cal/$');
    const removed = nextDialogMessage(page);
    await page.getByTestId('home-post-delete').click();
    expect(await removed).toContain('Delete post');
    await expect(page.getByTestId('home-post-delete')).toHaveCount(0);
  });

  test('finds the saved receipt from scan history', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-home');
    await page.getByTestId('home-see-history').click();
    await page.getByTestId('history-search').fill('Gallery');
    await page.getByTestId('history-search-submit').click();
    await expect(page.getByTestId('history-receipt-name')).toHaveText('Gallery Grill');
    await page.getByTestId('history-sort-score').click();
    await expect(page.getByTestId('history-receipt-name')).toHaveText('Gallery Grill');
    await expect(page.getByTestId('history-end')).toHaveText('No more scans');
  });

  test('shows this week spend and best meal on the profile', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-profile');
    await expect(page.getByTestId('profile-week-spent')).toHaveText('$8.00');
    await expect(page.getByTestId('profile-week-score')).toHaveText('200');
    await expect(page.getByTestId('profile-week-best')).toHaveText('Gallery Grill, 200 cal/$');
    await expect(page.getByTestId('profile-streak')).toHaveText('1-day streak');
    await expect(page.getByTestId('profile-favorite')).toContainText('Gallery Grill');
  });

  test('shares a branded card of the best meal', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-profile');
    await expect(page.getByTestId('share-card-restaurant')).toHaveText('Gallery Grill');
    await page.evaluate(() => {
      const target = window as Window & { __sharedFile?: string };
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: () => true,
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: { files?: Array<{ name?: string }> }) => {
          target.__sharedFile = data.files?.[0]?.name;
        },
      });
    });
    await page.getByTestId('profile-share-card').click();
    await expect
      .poll(async () =>
        page.evaluate(() => (window as Window & { __sharedFile?: string }).__sharedFile ?? '')
      )
      .toBe('biteback-card.png');
  });

  test('lists the diner on the leaderboard', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-leaderboard');
    await expect(page.getByText('Leaderboard', { exact: true }).first()).toBeVisible();
    await page.getByText('All Time', { exact: true }).click();
    await expect(page.getByTestId('leaderboard-name').filter({ hasText: username })).toBeVisible();
    await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Ada Austin' })).toBeVisible();
  });

  test('edits the profile city and filters the leaderboard', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-profile');
    await page.getByTestId('profile-edit').click();
    await page.getByTestId('profile-name-input').fill(`${username} eats`);
    await page.getByTestId('profile-city-input').fill('Austin');
    await page.getByTestId('profile-diet-vegetarian').click();
    await page.getByTestId('profile-allergies').fill('peanuts, peanuts');
    await page.getByTestId('profile-save').click();

    await expect(page.getByTestId('profile-display-name')).toHaveText(`${username} eats`);
    await expect(page.getByTestId('profile-plan')).toHaveText('Free plan');
    await expect(page.getByText('Austin')).toBeVisible();
    await expect(page.getByTestId('profile-diet')).toHaveText('Vegetarian, No peanuts');

    await openTab(page, 'tab-leaderboard');
    await page.getByTestId('leaderboard-scope-city').click();
    await expect(page.getByTestId('leaderboard-name').filter({ hasText: `${username} eats` })).toBeVisible();
    await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Ada Austin' })).toBeVisible();
    await expect(page.getByTestId('leaderboard-name').filter({ hasText: 'Nia New York' })).toHaveCount(0);
  });

  test('lists nearby best-value restaurants for the profile city', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-map');
    await expect(page.getByTestId('map-city')).toHaveText('Austin');
    await expect(page.getByTestId('restaurant-spot-name').filter({ hasText: 'Taco Stand' })).toBeVisible();
    await expect(page.getByTestId('map-bitter-scale').first()).toBeVisible();
    await page.getByTestId('restaurant-spot').filter({ hasText: 'Taco Stand' }).click();
    await expect(page.getByTestId('restaurant-page-name')).toHaveText('Taco Stand');
    await expect(page.getByTestId('restaurant-crowd-score')).toHaveText('200');
    await expect(page.getByTestId('restaurant-visits-empty')).toBeVisible();
    await page.getByTestId('restaurant-back').click();
    await expect(page.getByTestId('restaurant-spot-name').filter({ hasText: 'Salad Bar' })).toHaveCount(0);
    await expect(page.getByTestId('restaurant-map')).toHaveCount(0);
  });

  test('compares two saved meals and marks the better deal', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await page.getByTestId('results-restaurant').fill('Salad Stop');
    await page.getByTestId('results-subtotal').fill('9');
    await page.getByTestId('results-total').fill('10');
    await page.getByTestId('results-calories').fill('400');
    await saveAndAccept(page);

    await openTab(page, 'tab-home');
    await page.getByTestId('home-see-history').click();
    await page.getByTestId('history-compare').click();
    await page.getByTestId('compare-meal').filter({ hasText: 'Gallery Grill' }).click();
    await page.getByTestId('compare-meal').filter({ hasText: 'Salad Stop' }).click();

    const grill = page.getByTestId('compare-column').filter({ hasText: 'Gallery Grill' });
    const salad = page.getByTestId('compare-column').filter({ hasText: 'Salad Stop' });
    await expect(grill.getByTestId('compare-score')).toHaveText('200 cal/$');
    await expect(grill.getByTestId('compare-winner')).toHaveText('Better deal');
    await expect(salad.getByTestId('compare-score')).toHaveText('40 cal/$');
    await expect(salad.getByTestId('compare-winner')).toHaveCount(0);
    await expect(page.getByTestId('compare-gap')).toHaveText('160 more cal/$');
    await expect(page.getByTestId('compare-bitter-scale').first()).toBeVisible();

    await page.getByTestId('compare-mode-restaurants').click();
    await expect(page.getByTestId('compare-restaurant-hint')).toBeVisible();
    await page.getByTestId('compare-source-history').click();
    await expect(page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Gallery Grill' })).toBeVisible();
    await page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Gallery Grill' }).click();
    await page.getByTestId('compare-restaurant-pick').filter({ hasText: 'Salad Stop' }).click();
    await expect(page.getByTestId('compare-restaurant-result')).toBeVisible();
    await expect(page).toHaveURL(/mode=restaurants/);
    await page.reload();
    await expect(page.getByTestId('compare-restaurant-result')).toBeVisible();
    await expect(page).toHaveURL(/mode=restaurants/);
  });

  test('resumes an unfinished draft and discards another', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await expect(page.getByText('Review receipt')).toBeVisible();
    await page.getByTestId('results-back').click();

    await openTab(page, 'tab-home');
    const unfinished = page.getByTestId('home-receipt-card').filter({ hasText: 'Unfinished' });
    await expect(unfinished.getByTestId('home-receipt-draft')).toHaveText('Unfinished');
    await unfinished.getByText('Unfinished scan').click();

    await expect(page.getByText('Review receipt')).toBeVisible();
    await expect(page.getByTestId('results-draft-banner')).toBeVisible();
    await expect(page.getByTestId('results-restaurant')).toHaveValue('');
    await expect(page.getByTestId('results-save')).toBeVisible();
    await expect(page.getByTestId('results-share')).toHaveCount(0);
    const storedPhoto = page.getByTestId('results-receipt-image');
    await expect(storedPhoto).toBeVisible();
    await expect
      .poll(async () =>
        storedPhoto.evaluate((element) => {
          const image =
            element instanceof HTMLImageElement ? element : element.querySelector('img');
          return image?.getAttribute('src') ?? '';
        })
      )
      .toMatch(/original\.(jpg|png|webp)/);

    await page.getByTestId('results-restaurant').fill('Resumed Grill');
    await page.getByTestId('results-subtotal').fill('4');
    await page.getByTestId('results-total').fill('4');
    await page.getByTestId('results-calories').fill('200');
    await saveAndAccept(page);

    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Resumed Grill' })).toBeVisible();
    await expect(page.getByTestId('home-receipt-draft')).toHaveCount(0);

    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await expect(page.getByText('Review receipt')).toBeVisible();
    await page.getByTestId('results-back').click();
    await openTab(page, 'tab-home');
    const abandoned = page.getByTestId('home-receipt-card').filter({ hasText: 'Unfinished' });
    await expect(abandoned.getByTestId('home-receipt-draft')).toBeVisible();
    await abandoned.getByText('Unfinished scan').click();

    await expect(page.getByTestId('results-discard')).toBeVisible();
    const discarded = nextDialogMessage(page);
    await page.getByTestId('results-discard').click();
    expect(await discarded).toContain('This unfinished scan and its photo will be deleted.');

    await expect(page.getByTestId('home-username')).toBeVisible();
    await expect(page.getByTestId('home-receipt-draft')).toHaveCount(0);
    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Resumed Grill' })).toBeVisible();
    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Gallery Grill' })).toBeVisible();
  });

  test('edits a saved receipt and deletes it', async ({ page }) => {
    await signIn(page, email, password);
    await page.getByTestId('home-receipt-card').filter({ hasText: 'Gallery Grill' }).click();

    await expect(page.getByTestId('results-edit')).toBeVisible();
    await expect(page.getByTestId('results-delete')).toBeVisible();
    await expect(page.getByTestId('results-share')).toBeVisible();
    await page.getByTestId('results-edit').click();

    await expect(page.getByText('Review receipt')).toBeVisible();
    await expect(page.getByTestId('results-restaurant')).toHaveValue('Gallery Grill');
    await expect(page.getByTestId('results-discard')).toHaveCount(0);
    const itemName = `Side ${stamp}`;
    await page.getByTestId('results-restaurant').fill('Edited Grill');
    await page.getByTestId('results-item-name').fill(itemName);
    await page.getByTestId('results-item-price').fill('2');
    await page.getByTestId('results-add-item').click();
    await expect(page.getByText(`1× ${itemName}`)).toBeVisible();
    await page.getByTestId('results-edit-item-item-1').click();
    await expect(page.getByTestId('results-item-price')).toHaveValue('2');
    await page.getByTestId('results-item-price').fill('3');
    await page.getByTestId('results-add-item').click();
    await expect(page.getByText(`$3.00, calories unknown`)).toBeVisible();

    await saveAndAccept(page, 'Receipt saved!');

    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Edited Grill' })).toBeVisible();
    await page.getByTestId('home-receipt-card').filter({ hasText: 'Edited Grill' }).click();
    await expect(page.getByText(`1× ${itemName}`)).toBeVisible();
    await expect(page.getByText('$3.00', { exact: true })).toBeVisible();

    const deleted = nextDialogMessage(page);
    await page.getByTestId('results-delete').click();
    expect(await deleted).toContain('This receipt and its photo will be deleted.');

    await expect(page.getByTestId('home-username')).toBeVisible();
    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Edited Grill' })).toHaveCount(0);
    await expect(page.getByTestId('home-receipt-name').filter({ hasText: 'Resumed Grill' })).toBeVisible();
  });

  test('warns before saving the same receipt twice', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await expect(page.getByText('Review receipt')).toBeVisible();
    await page.getByTestId('results-restaurant').fill('Dup Diner');
    await page.getByTestId('results-subtotal').fill('9');
    await page.getByTestId('results-total').fill('10');
    await page.getByTestId('results-calories').fill('900');
    await saveAndAccept(page);

    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await expect(page.getByText('Review receipt')).toBeVisible();
    await page.getByTestId('results-restaurant').fill('Dup Diner');
    await page.getByTestId('results-subtotal').fill('9');
    await page.getByTestId('results-total').fill('10');
    await page.getByTestId('results-calories').fill('900');
    await page.getByTestId('results-save').click();
    await expect(page.getByTestId('results-duplicate-warning')).toBeVisible();
    await expect(page.getByText('Looks like you already saved this receipt')).toBeVisible();
    const duplicate = page.getByTestId('results-duplicate-warning');
    await expect(duplicate.getByTestId('results-duplicate-restaurant').filter({ hasText: 'Dup Diner' })).toBeVisible();
    await expect(duplicate.getByTestId('results-duplicate-total').filter({ hasText: '$10.00' }).first()).toBeVisible();
    await expect(duplicate.getByTestId('results-duplicate-date').first()).toBeVisible();
    await page.getByTestId('results-duplicate-cancel').click();
    await expect(page.getByTestId('results-duplicate-warning')).toHaveCount(0);
    await expect(page.getByTestId('results-save')).toBeVisible();

    await page.getByTestId('results-save').click();
    await expect(page.getByTestId('results-duplicate-warning')).toBeVisible();
    await page.getByTestId('results-duplicate-view').first().click();
    await expect(page.getByTestId('results-edit')).toBeVisible();
    await expect(page.getByTestId('results-restaurant-page')).toBeVisible();

    await openTab(page, 'tab-scan');
    await chooseGalleryPhoto(page);
    await page.getByTestId('results-restaurant').fill('Dup Diner');
    await page.getByTestId('results-subtotal').fill('9');
    await page.getByTestId('results-total').fill('10');
    await page.getByTestId('results-calories').fill('900');
    await page.getByTestId('results-save').click();
    await expect(page.getByTestId('results-duplicate-warning')).toBeVisible();
    const savedAnyway = nextDialogMessage(page);
    await page.getByTestId('results-duplicate-save-anyway').click();
    expect(await savedAnyway).toContain('Receipt saved');
    await expect(page.getByTestId('meal-rating-card')).toBeVisible();
  });

  test('signs out and signs back in', async ({ page }) => {
    await signIn(page, email, password);
    await openTab(page, 'tab-profile');
    page.once('dialog', (dialog) => {
      void dialog.accept();
    });
    await page.getByTestId('profile-signout').click();
    await expect(page.getByTestId('login-email')).toBeVisible();

    await page.getByTestId('login-email').fill(email);
    await page.getByTestId('login-password').fill(password);
    await page.getByTestId('login-submit').click();
    await skipOnboardingIfShown(page);
    await expect(page.getByTestId('home-username')).toHaveText(`${username} eats`);
  });

  test('exports account data and deletes the account', async ({ page }) => {
    await signIn(page, email, password);
    const downloads: string[] = [];
    page.on('download', (download) => {
      downloads.push(download.suggestedFilename());
    });
    await openTab(page, 'tab-profile');
    await page.getByTestId('profile-export').click();
    await expect(page.getByTestId('profile-export-success')).toBeVisible();
    await expect.poll(() => downloads).toEqual(
      expect.arrayContaining(['biteback-export.json', 'biteback-receipts.csv']),
    );

    page.once('dialog', (dialog) => {
      void dialog.accept();
    });
    await page.getByTestId('profile-delete').click();
    await expect(page.getByTestId('login-email')).toBeVisible();

    await page.getByTestId('login-email').fill(email);
    await page.getByTestId('login-password').fill(password);
    await page.getByTestId('login-submit').click();
    await expect(page.getByText(/invalid|failed|not found|credentials/i)).toBeVisible();
  });
});
