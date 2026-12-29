import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

async function expectDialCentered(page: Page, dialTestID: string) {
  const ring = page.getByTestId(`${dialTestID}-ring`);
  const score = page.getByTestId(`${dialTestID}-score`);
  await expect(ring).toBeVisible();
  await expect(score).toBeVisible();
  await expect
    .poll(async () => {
      const ringBox = await ring.boundingBox();
      const scoreBox = await score.boundingBox();
      if (!ringBox || !scoreBox) return Number.POSITIVE_INFINITY;
      const dx = Math.abs(ringBox.x + ringBox.width / 2 - (scoreBox.x + scoreBox.width / 2));
      const dy = Math.abs(ringBox.y + ringBox.height / 2 - (scoreBox.y + scoreBox.height / 2));
      return Math.max(dx, dy);
    })
    .toBeLessThanOrEqual(2);
}

test('centers the score dial on Discover, the restaurant page, and the dish page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);

  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-share-dial')).toBeVisible();
  await expect(page.getByText('Bitter Scale')).toHaveCount(0);
  await expectDialCentered(page, 'discover-share-dial');

  await page.getByTestId('discover-row').first().click();
  await expect(page.getByTestId('restaurant-bitter-scale')).toBeVisible();
  await expectDialCentered(page, 'restaurant-bitter-scale');
  await page.getByTestId('restaurant-score-info').click();
  await expect(page.getByTestId('score-info-sheet')).toBeVisible();
  await expect(page.getByTestId('score-info-title')).toHaveText('How the score works');
  await page.getByTestId('score-info-close').click();

  await page.getByTestId('restaurant-item-chicken burrito (sample)').click();
  await expect(page.getByTestId('dish-bitter-scale')).toBeVisible();
  await expect(page.getByText('Bitter Scale')).toHaveCount(0);
  await expectDialCentered(page, 'dish-bitter-scale');
});

test('keeps the dial centered when reduced motion is on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.getByTestId('home-discover').click();
  await expect(page.getByTestId('discover-share-dial')).toBeVisible();
  await expectDialCentered(page, 'discover-share-dial');

  await page.getByTestId('discover-search-mode-dishes').click();
  await page.getByTestId('discover-search').fill('burrito');
  await page.getByTestId('discover-dish-row').first().click();
  await expect(page.getByTestId('dish-bitter-scale')).toBeVisible();
  await expectDialCentered(page, 'dish-bitter-scale');
});
