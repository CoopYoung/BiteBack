import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.STORE_SCREENSHOT_PORT ?? '8091';
const baseURL = `http://127.0.0.1:${port}`;

const sizes = [
  { folder: '6.9', width: 440, height: 956, scale: 3 },
  { folder: '6.7', width: 430, height: 932, scale: 3 },
];

function run(command, args, env) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function waitForServer(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function signIn(page) {
  await page.goto('/');
  await page.getByTestId('login-email').fill('ada@sample.test');
  await page.getByTestId('login-password').fill('password123');
  await page.getByTestId('login-submit').click();
  await page.getByTestId('home-username').waitFor({ state: 'visible' });
}

async function hideDemoBanner(page) {
  await page.addStyleTag({
    content: '[data-testid="demo-banner"]{display:none !important;}',
  });
}

async function capture(page, folder, name) {
  const dir = join(root, 'store', 'ios', 'screenshots', folder);
  mkdirSync(dir, { recursive: true });
  await hideDemoBanner(page);
  await page.screenshot({
    path: join(dir, `${name}.png`),
    fullPage: false,
  });
}

async function captureFlow(browser, size) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.scale,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await signIn(page);
  await capture(page, size.folder, '01-home');

  await page.getByTestId('home-receipt-card').first().click();
  await page.getByTestId('results-bitter-scale').waitFor({ state: 'visible' });
  await capture(page, size.folder, '02-scan-results');

  await page.getByTestId('results-restaurant-page').click();
  await page.getByTestId('restaurant-page').waitFor({ state: 'visible' });
  await capture(page, size.folder, '03-restaurant');

  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-discover').click();
  await page.getByTestId('discover-city-label').waitFor({ state: 'visible' });
  await capture(page, size.folder, '04-discover');

  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-see-history').click();
  await page.getByTestId('history-compare').click();
  await page.getByTestId('compare-meal').nth(0).click();
  await page.getByTestId('compare-meal').nth(1).click();
  await page.getByTestId('compare-result').waitFor({ state: 'visible' });
  await capture(page, size.folder, '05-compare');

  await page.getByTestId('tab-leaderboard').click();
  await page.getByTestId('leaderboard-scope-city').waitFor({ state: 'visible' });
  await capture(page, size.folder, '06-leaderboard');

  await context.close();
}

const demoEnv = {
  ...process.env,
  EXPO_NO_TELEMETRY: '1',
  EXPO_PUBLIC_DEMO: '1',
  EXPO_PUBLIC_SKIP_ONBOARDING: '1',
};

run('npx', ['expo', 'export', '--platform', 'web', '--clear'], demoEnv);

const server = spawn('node', ['scripts/serve-web.mjs'], {
  cwd: root,
  env: { ...demoEnv, E2E_PORT: port },
  stdio: 'inherit',
});

try {
  await waitForServer(baseURL, 30_000);
  const browser = await chromium.launch();
  try {
    for (const size of sizes) {
      await captureFlow(browser, size);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill('SIGTERM');
}

console.log('Store screenshots written to store/ios/screenshots');
