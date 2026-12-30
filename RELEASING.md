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
15. `20261230140000_compare_restaurants.sql`
16. `20261230190000_oauth_profiles.sql`

Never edit a migration that is already merged. New files must sort after
the latest timestamp on `main`.

Saved-item alerts are generated inside `refresh_bitter_scores()` after
a receipt, rating, or hidden-author change. Hosted Supabase does not
need a separate cron job for those alerts. Keep the existing cleanup
schedules below.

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
supabase functions deploy scan-receipt nutrition-lookup apple-auth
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

## 4a. Sign in with Apple and Google

Keep these values out of the repo.

1. Apple Developer: enable Sign in with Apple on the App ID. Create a
   Services ID for web and Android, set the domain to
   `<project-ref>.supabase.co`, and set the return URL to
   `https://<project-ref>.supabase.co/auth/v1/callback`. Create a Sign
   in with Apple key and download the `.p8` file.
2. Supabase Auth → Providers → Apple: enable it. Put the Services ID
   first in Client IDs, then the iOS bundle ID, then
   `host.exp.Exponent` if you test native Apple in Expo Go. Paste the
   generated Apple secret. Rotate that secret at least every 6 months.
3. Google Cloud: create OAuth client IDs for iOS, Android, and web.
   The web client is the one Supabase uses for the browser flow.
4. Supabase Auth → Providers → Google: enable it and paste the web
   client ID and secret.
5. Supabase Auth → URL configuration: add
   `biteback://auth/callback`, the production web origin, and
   `exp://**` (or the exact Expo Go URL) to Redirect URLs.
6. Hosted Auth: keep **Confirm email** enabled so an unverified
   email/password signup cannot take over a later Apple or Google
   sign-in with the same address. Automatic linking then attaches a
   verified provider email to the existing confirmed account.
7. For Apple token revoke on account deletion:

```bash
supabase secrets set APPLE_TEAM_ID=... APPLE_KEY_ID=... APPLE_CLIENT_ID=com.example.biteback APPLE_PRIVATE_KEY="$(cat AuthKey_XXXX.p8)"
supabase functions deploy apple-auth
```

`APPLE_CLIENT_ID` is the iOS bundle ID for native codes. If secrets
are missing, deletion still removes the BiteBack account.

## 5. Owner review

- Replace `[Company name]` and `[contact email]` in the privacy, terms, and About drafts.
- Remove the "Draft - owner must review before launch" banner only after that review.
- Replace placeholder bundle IDs `com.example.biteback` with the real iOS and Android IDs.
- Confirm Privacy still matches what the app collects, including Sign in with Apple and Google, receipt photos sent to the configured AI vision provider, and item names sent to USDA FoodData Central when those lookups are on.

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
