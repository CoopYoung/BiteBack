# Releasing BiteBack

Use this checklist before a store or hosted release. `app.json` is the
source of truth for the app version, build number, permissions, and
privacy manifest. `app.config.ts` spreads that file, injects the git
commit for About, and reads bundle id, Android package, and EAS project
id from the environment when those values are set.

`npm run check:store` is safe on every branch. `npm run release:check`
is a release-time gate: it fails on placeholder bundle IDs, `[Company
name]` / `[contact email]`, missing production `EXPO_PUBLIC_` env,
`EXPO_PUBLIC_DEMO`, a missing EAS project id, and the placeholder App
Store Connect app id. CI does not run `release:check`.

## Owner checklist (iOS / App Store)

Do these in order. This repository does not contain Apple, Expo, or
Supabase production credentials.

1. Enroll in the [Apple Developer Program](https://developer.apple.com/programs/).
2. Pick the real iOS bundle ID and Android package. Keep them identical
   unless you have a reason not to. Do not ship `com.example.biteback`.
3. Install nothing extra for EAS. Use the pinned CLI through npx:

```bash
npx eas-cli@16.32.0 login
npx eas-cli@16.32.0 init
```

   `eas init` creates the Expo project and prints a project id. Save that
   non-secret id in `app.json` under `expo.extra.eas.projectId`.
   EAS CLI needs this id to find the project before it can load the
   project's EAS environment variables. Alternatively, export
   `EAS_PROJECT_ID` in the shell that runs the CLI and pass it to the
   GitHub Actions workflow. Do not commit Expo tokens.

4. Set EAS environment variables for the `preview` and `production`
   environments (Expo dashboard or `npx eas-cli@16.32.0 env:create`):

   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   - `IOS_BUNDLE_IDENTIFIER`
   - `ANDROID_PACKAGE`

   Use Plain text or Sensitive visibility so EAS CLI can read these
   variables when resolving the app config.

   Leave `EXPO_PUBLIC_DEMO` unset. Vision, USDA, and service-role keys
   stay in Supabase secrets, never in `EXPO_PUBLIC_*`.

5. Create the app in [App Store Connect](https://appstoreconnect.apple.com)
   with the real bundle ID. Copy the numeric Apple ID (`ascAppId`) into
   `eas.json` → `submit.production.ios.ascAppId` (replace `0000000000`).
6. Replace `[Company name]` and `[contact email]` in `constants/legal.ts`
   and in `store/ios/`. Host a real privacy policy and support URL, then
   put those URLs in `store/ios/privacy-url.txt` and
   `store/ios/support-url.txt`. Also update
   `store/ios/marketing-url.txt` and `store/ios/copyright.txt`, and remove
   the draft banner from `constants/legal.ts` after reviewing it.
7. Create the App Review reviewer account on hosted Supabase using
   `store/reviewer-account.md`. Put the email and password only in App
   Store Connect.
8. Run the release gate with production env loaded:

```bash
npm run check:store
npm run release:check
```

9. Build the store binary:

```bash
npx eas-cli@16.32.0 build --profile production --platform ios
```

   Every production EAS build, including the manual GitHub Actions build,
   runs `check:store` and `release:check` automatically before installing
   dependencies.

   Production uses remote app versioning and auto-increments the build
   number. Preview builds (`--profile preview`) are internal iOS device
   builds and Android APKs for TestFlight-style testing on registered
   devices. TestFlight itself uses the production/store build.

10. Submit to App Store Connect:

```bash
npx eas-cli@16.32.0 submit --profile production --platform ios
```

11. In App Store Connect, add the production build to TestFlight. Sign
    in with the reviewer account, scan or save a meal, open Profile, and
    confirm Delete Account is reachable.
12. Fill App Privacy from `store/ios/app-privacy.md`. Paste listing copy
    from `store/ios/`. Upload screenshots from
    `store/ios/screenshots/6.9/` (1320×2868) and
    `store/ios/screenshots/6.7/` (1290×2796).
13. Paste `store/ios/review-notes.txt` into App Review notes, with the
    reviewer credentials filled in on App Store Connect only.
14. Submit for review.

A `development` EAS profile is not included. It would need
`expo-dev-client`, which is not an approved package. Ask the owner
before adding that client.

Optional: GitHub Actions → **EAS Build** (`workflow_dispatch`) runs
`npx eas-cli@16.32.0 build` when the `EXPO_TOKEN` repository secret is
set. A production profile also runs `npm run release:check` first, using
the `EAS_PROJECT_ID`, `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, `IOS_BUNDLE_IDENTIFIER`, and
`ANDROID_PACKAGE` repository variables. That workflow does not run on
pull requests.

## Owner checklist (Google Play, brief)

1. Create a Google Play Console app with the real Android package.
2. Set the same EAS env vars as iOS, including `ANDROID_PACKAGE`.
3. Build: `npx eas-cli@16.32.0 build --profile production --platform android`
   (AAB). Preview Android builds are APKs: `--profile preview`.
4. Create a Play service account and let EAS store the JSON key. Do not
   commit that file.
5. Submit to the internal track:
   `npx eas-cli@16.32.0 submit --profile production --platform android`
6. A standalone Android build that shows native maps needs a Google Maps
   API key in app config. This repo does not add one. Expo Go supplies
   its own key. Web maps stay a list.

## 1. Bump the version

1. Update `expo.version` in `app.json` (semver, for example `1.0.1`).
2. Production builds auto-increment `ios.buildNumber` and
   `android.versionCode` from the remote EAS version source. Do not
   reuse a store build number.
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
2. `20261229180000_receipt_scan_and_nutrition.sql`
3. `20261229181000_refund_receipt_scan.sql`
4. `20261229190000_moderation_notices.sql`
5. `20261229191000_moderation_actions.sql`
6. `20261229192000_content_appeals.sql`
7. `20261229193000_moderation_log_account_delete.sql`
8. `20261229194000_moderation_notice_and_log_details.sql`
9. `20261229220000_notification_preferences.sql`
10. `20261229221000_notification_delivery.sql`
11. `20261229222000_notification_retention.sql`
12. `20261229223000_notification_review_fixes.sql`
13. `20261230110000_saved_item_alerts.sql`
14. `20261230111000_export_saved_items.sql`
15. `20261230120000_score_refresh_scale.sql`
16. `20261230130000_scan_precheck_metrics.sql`
17. `20261230140000_compare_restaurants.sql`
18. `20261230149000_ops_health_score_refresh_precheck.sql`
19. `20261230160000_ugc_content_filter.sql`
20. `20261230200000_city_cold_start.sql`
21. `20261230210000_premium_subscriptions.sql`
22. `20261230211000_export_subscription.sql`
23. `20261230212000_premium_review_fixes.sql`

Never edit a migration that is already merged. New files must sort after
the latest timestamp on `main`. The Q32 files live in
`20261230210000`–`20261230219000` so a hosted `db push` does not need
`--include-all`.

Saved-item alerts are generated inside `refresh_bitter_scores()` after
a receipt, rating, or hidden-author change. Keep that path. After
`20261230120000_score_refresh_scale.sql`, also schedule incremental and
full score refresh as below.

## 3a. Schedule cleanup on hosted Supabase

`cleanup_app_errors()` deletes crash reports older than 30 days.
`cleanup_read_notifications()` deletes read notifications older than 90
days. Both are executable only by `service_role`.

1. In the hosted project, enable the `pg_cron` extension.
2. In the SQL editor, schedule both jobs. The session sets the service
   role claim so the functions accept the call:

```sql
select cron.schedule(
  'biteback-cleanup-app-errors',
  '0 3 * * *',
  $$
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.cleanup_app_errors();
  $$
);

select cron.schedule(
  'biteback-cleanup-read-notifications',
  '15 3 * * *',
  $$
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.cleanup_read_notifications();
  $$
);
```

3. Confirm the jobs with `select * from cron.job;`. Do not grant these
   functions to `anon` or `authenticated`.

## 3b. Schedule score refresh on hosted Supabase

`refresh_bitter_scores()` with no city list is still a full refresh.
Receipt writes still refresh scores when the lock is free, so scores
do not go stale just because the new cron jobs are missing. If two
refreshes overlap, the later write leaves the city dirty. App health
shows the last score refresh and flags a stale refresh when dirty
cities remain.

If an older job already calls `refresh_bitter_scores()`, unschedule or
replace it so refreshes are not doubled:

```sql
select cron.unschedule(jobid)
from cron.job
where command ilike '%refresh_bitter_scores%'
  and jobname not in (
    'biteback-refresh-bitter-scores-incremental',
    'biteback-refresh-bitter-scores-full'
  );
```

Then schedule incremental catch-up and a nightly full rebuild. Both
functions are executable only by `service_role`. Saved-item alerts
still run inside `refresh_bitter_scores()`.

```sql
select cron.schedule(
  'biteback-refresh-bitter-scores-incremental',
  '*/5 * * * *',
  $$
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.refresh_bitter_scores_incremental();
  $$
);

select cron.schedule(
  'biteback-refresh-bitter-scores-full',
  '30 3 * * *',
  $$
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.refresh_bitter_scores_full();
  $$
);
```

To rebuild scores by hand after a restore:

```sql
select public.refresh_bitter_scores();
-- or
select public.refresh_bitter_scores_full();
```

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
- `EXPO_PUBLIC_REVENUECAT_IOS_KEY`
- `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
- optional `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID` (default `premium`)

## 4a. Premium checkout with RevenueCat

Do this after the subscription migrations are applied. Do not commit
the secret REST key or the webhook Authorization secret.

1. Create a RevenueCat project. Add an iOS app and an Android app that
   match the real bundle IDs.
2. In App Store Connect, create a subscription group and monthly and
   annual auto-renewing products. Add sandbox testers.
3. In Google Play Console, create a subscription with monthly and annual
   base plans. Add license testers.
4. In RevenueCat, create entitlement `premium` (or the id you will set
   in `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID` and
   `REVENUECAT_ENTITLEMENT_ID`). Attach the store products.
5. Create an offering with monthly and annual packages and make it the
   current offering.
6. Copy the public SDK keys into the Expo env:
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY` and
   `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`. These are public SDK keys.
7. Set a webhook Authorization secret, then:

```bash
supabase secrets set REVENUECAT_WEBHOOK_AUTH=... REVENUECAT_SECRET_API_KEY=...
# optional: REVENUECAT_ENTITLEMENT_ID=premium
# RevenueCat sends its own Authorization secret, not a Supabase JWT.
supabase functions deploy revenuecat-webhook --no-verify-jwt
supabase functions deploy sync-premium
```

8. In RevenueCat, set the webhook URL to
   `https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook`
   and the same Authorization header value as `REVENUECAT_WEBHOOK_AUTH`.
9. Put the RevenueCat secret REST API key only in
   `REVENUECAT_SECRET_API_KEY`. Never ship it in the app.
10. Store purchases need a development or production build. Expo Go uses
    RevenueCat preview mode and must not crash. Web shows that purchases
    are available in the iOS and Android app. Demo mode
    (`EXPO_PUBLIC_DEMO=1`) uses a fake paywall that never charges.
11. Sandbox test: install a preview or production build, sign in with a
    sandbox tester, open Profile → Upgrade to Premium, buy monthly or
    annual, then Restore purchases. Confirm Profile shows Premium and
    the scan cap is 100. Cancel in the store and confirm access stays
    until expiration. A refund must drop the account back to the free
    scan cap.

`eas.json` has preview and production profiles. A development client
profile is not included.

## 5. Owner review

- Replace `[Company name]` and `[contact email]` in the privacy, terms, and About drafts.
- Remove the "Draft - owner must review before launch" banner only after that review.
- Replace placeholder bundle IDs `com.example.biteback` with the real iOS and Android IDs.
- Confirm Privacy still matches what the app collects, including receipt photos sent to the configured AI vision provider and item names sent to USDA FoodData Central when those lookups are on.
- iPhone only: `ios.supportsTablet` is false until iPad layouts and iPad screenshots exist.
- Export compliance: the app uses standard HTTPS only, so `ITSAppUsesNonExemptEncryption` is false.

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

Before a store upload, also run `npm run release:check` with production
env. Do not add that command to default CI.

Manual checks:

1. Sign in, open Profile, confirm Delete Account is on that screen.
2. Open Privacy, Terms, About, and Open-source licenses from Profile.
3. About shows version, build, and git commit.
4. Scan a receipt from camera or gallery and save it.
5. Export data from Profile.
6. Demo mode: `npm run dev:web:demo` still signs in and opens About.
7. Open Profile → Upgrade to Premium. Demo checkout must not charge.
   Web without demo mode should say purchases are available in the iOS
   and Android app.

## 7. Store listing

- Name: BiteBack
- Camera permission: used to scan receipts
- Photo library permission: used to pick a receipt photo. Android uses the system photo picker and does not request broad access to media.
- Google Play Billing permission: used for Premium subscriptions
- No GPS, microphone, or unused permission prompts
- Draft listing copy, privacy answers, and review notes live in `store/ios/`
