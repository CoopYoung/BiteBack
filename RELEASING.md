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
15. `20261230120000_score_refresh_scale.sql`
16. `20261230130000_scan_precheck_metrics.sql`
17. `20261230140000_compare_restaurants.sql`
18. `20261230150000_ops_health_score_refresh_precheck.sql`

Never edit a migration that is already merged. New files must sort after
the latest timestamp on `main`.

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
