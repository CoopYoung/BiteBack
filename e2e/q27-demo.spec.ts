import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('home-username')).toBeVisible();
}

test('slides the tab indicator, keeps dish titles readable, and polishes the restaurant page', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByTestId('tab-bar-glass')).toBeVisible();
  await expect(page.getByTestId('tab-bar-indicator')).toBeVisible();
  await page.getByTestId('tab-scan').click();
  await expect(page.getByTestId('tab-scan')).toBeVisible();
  await expect(page.getByTestId('scan-gallery-fallback')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('home-username')).toBeVisible();

  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-search-mode-dishes').click();
  await page.getByTestId('discover-search').fill('burrito');
  await page.getByTestId('discover-dish-row').first().click();
  await expect(page.getByTestId('dish-page-name')).toBeVisible();
  await expect(page.getByTestId('dish-bitter-history')).toBeVisible();
  const titleBox = await page.getByTestId('dish-page-name').boundingBox();
  expect(titleBox?.height ?? 0).toBeLessThan(56);

  await page.getByTestId('dish-restaurant-link').click();
  await expect(page.getByTestId('restaurant-crowd-score')).toBeVisible();
  await expect(page.getByTestId('verdict-go')).toBeVisible();
  const goBox = await page.getByTestId('verdict-go').boundingBox();
  const avoidBox = await page.getByTestId('verdict-avoid').boundingBox();
  expect(goBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(avoidBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(Math.abs((goBox?.width ?? 0) - (avoidBox?.width ?? 0))).toBeLessThanOrEqual(2);
});

test('shows a glass toast after saving a restaurant and dismissing a notification', async ({
  page,
}) => {
  await signIn(page);
  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-row').first().click();
  await page.getByTestId('restaurant-favorite').click();
  await expect(page.getByTestId('toast-success')).toBeVisible();
  const toastBox = await page.getByTestId('toast-host').boundingBox();
  const tabBox = await page.getByTestId('tab-home').boundingBox();
  expect((toastBox?.y ?? 0) + (toastBox?.height ?? 0)).toBeLessThanOrEqual((tabBox?.y ?? 844) + 1);
  await page.getByLabel('Dismiss notification').click();
  await expect(page.getByTestId('toast-success')).toHaveCount(0);

  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-notifications').click();
  await expect(page.getByTestId('notification-row').first()).toBeVisible();
  const before = await page.getByTestId('notification-row').count();
  await page.getByTestId('notification-dismiss').first().click();
  await expect(page.getByTestId('notification-row')).toHaveCount(before - 1);
});

test('keeps scrolling lists inside the screen above the tab bar', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tab-scan')).toHaveAttribute('href', /scan/);

  const checkList = async () => {
    const list = page.getByTestId('skeleton-crossfade').filter({ visible: true }).last();
    await expect(list).toBeVisible();
    await expect
      .poll(async () =>
        list.evaluate((el) => {
          const content = el.firstElementChild?.getBoundingClientRect().height ?? 0;
          return Math.round(content - el.getBoundingClientRect().height);
        }),
      )
      .toBeLessThanOrEqual(1);
  };

  await checkList();
  await page.getByTestId('tab-leaderboard').click();
  await expect(page.getByRole('tab', { name: 'Leaderboard' })).toHaveAttribute('aria-selected', 'true');
  await checkList();

  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-search-mode-dishes').click();
  await page.getByTestId('discover-search').fill('burrito');
  await page.getByTestId('discover-dish-row').first().click();
  await expect(page.getByTestId('dish-bitter-history')).toBeVisible();
  await checkList();
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, 500);
  await expect(page.getByTestId('dish-page-name')).toBeInViewport();
});
