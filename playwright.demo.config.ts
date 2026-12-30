import { defineConfig, devices } from '@playwright/test';

const port = process.env.E2E_DEMO_PORT ?? '8090';

export default defineConfig({
  testDir: './e2e',
  testMatch: [
    '**/bitter-scale-demo.spec.ts',
    '**/offline-queue-demo.spec.ts',
    '**/discover-demo.spec.ts',
    '**/dish-demo.spec.ts',
    '**/leaderboard-demo.spec.ts',
    '**/verdicts-demo.spec.ts',
    '**/insights-demo.spec.ts',
    '**/moderation-demo.spec.ts',
    '**/scan-demo.spec.ts',
    '**/legal-demo.spec.ts',
    '**/export-demo.spec.ts',
    '**/score-flags-demo.spec.ts',
    '**/ops-health-demo.spec.ts',
    '**/notifications-demo.spec.ts',
    '**/saved-alerts-demo.spec.ts',
    '**/redesign-demo.spec.ts',
    '**/motion-demo.spec.ts',
    '**/score-dial-demo.spec.ts',
    '**/q27-demo.spec.ts',
    '**/score-refresh-demo.spec.ts',
    '**/scan-precheck-demo.spec.ts',
    '**/compare-restaurants-demo.spec.ts',
    '**/location-demo.spec.ts',
    '**/cold-start-demo.spec.ts',
    '**/app-review-demo.spec.ts',
  ],
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium-demo',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'node scripts/serve-web.mjs',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      ...process.env,
      E2E_PORT: port,
    },
  },
});
