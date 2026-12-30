# iOS store screenshots

Generated from Expo web demo mode with Playwright.

- `6.9/` — 1320×2868 (iPhone 6.9")
- `6.7/` — 1290×2796 (iPhone 6.7" / 6.5" fallback)

Screens: Home, scan results, restaurant, Discover, compare, leaderboard.

Regenerate:

```bash
npx playwright install chromium
npm run store:screenshots
```

The sample-data banner is hidden in these captures so the store listing
shows the product UI. Demo mode is not enabled in production builds.
