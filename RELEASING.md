# Releasing BiteBack

Use this checklist before a store or hosted release. `app.json` is the
source of truth for the app version and build number. `app.config.js`
spreads that file and adds the git commit for the About screen.

## 1. Bump the version

1. Update `expo.version` in `app.json` (semver, for example `1.0.1`).
2. Raise `expo.ios.buildNumber` (string) and `expo.android.versionCode` (integer). Never reuse a build number.
3. Keep `package.json` `version` the same as `expo.version`.
4. Run `npm run check:store` and confirm it passes.

## 2. Update the changelog

Add a section to `CHANGELOG.md` in Keep a Changelog format:

- Added, Changed, Fixed, Removed, Security
- Plain summaries, newest first
- Move Unreleased notes into the new version heading

## 3. Apply migrations

Apply every file in `supabase/migrations` that is not yet on the hosted
project, in filename order. Current latest on this branch's base:

1. `20261229170000_monthly_budget_insights.sql`

After a parallel vision-scan change lands, also apply that change's
migration if it is not already listed above. Never edit a migration that
is already merged. New files must sort after the latest timestamp on
`main`.

Then run:

```bash
supabase db lint --fail-on error
```

## 4. Edge Function secrets

The current `main` app does not ship Edge Functions. Receipt reading and
USDA lookup, when enabled, keep keys in Supabase secrets, not in the
Expo client:

```bash
supabase secrets set VISION_API_KEY=... VISION_API_BASE_URL=... VISION_MODEL=... USDA_API_KEY=...
supabase functions deploy scan-receipt nutrition-lookup
```

Optional fallback and daily caps, if that scan path is deployed:

```bash
supabase secrets set VISION_FALLBACK_API_KEY=... VISION_FALLBACK_BASE_URL=... VISION_FALLBACK_MODEL=...
supabase secrets set VISION_FREE_DAILY_CAP=10 VISION_PREMIUM_DAILY_CAP=100 VISION_DAILY_GLOBAL_CAP=2000
```

Do not put those values in `.env` as `EXPO_PUBLIC_*` variables. The
client only needs:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

## 5. Owner review

- Replace `[Company name]` and `[contact email]` in the privacy, terms, and About drafts.
- Remove the "Draft - owner must review before launch" banner only after that review.
- Replace placeholder bundle IDs `com.example.biteback` with the real iOS and Android IDs.
- Confirm Privacy still matches what the app collects, including receipt photos sent to the configured AI vision provider and item names sent to USDA FoodData Central when those lookups are on.

## 6. Smoke tests

Run locally or against the release candidate:

```bash
npm run lint
npm run typecheck
npm run check:store
npm run test:unit
npx supabase start
npm run test:integration
npm run test:e2e
```

Manual checks:

1. Sign in, open Profile, confirm Delete Account is on that screen.
2. Open Privacy, Terms, About, and Open-source licenses from Profile.
3. About shows version, build, and git commit.
4. Scan a receipt from camera or gallery and save it.
5. Export data from Profile.
6. Demo mode: `npm run dev:web:demo` still signs in and opens About.

## 7. Store listing

- Name: BiteBack
- Camera permission: used to scan receipts
- Photo library permission: used to pick a receipt photo. Android uses the system photo picker and does not request broad access to media.
- No GPS, microphone, or unused permission prompts
