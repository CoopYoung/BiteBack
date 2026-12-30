# Security

Bite Back is a diner-facing Expo app. The mobile and web clients talk to
Supabase with the anonymous key. Row Level Security, column grants, and
function EXECUTE grants are the access control. The service role stays on
the server and in local integration tests.

## Threat model

Attackers are assumed to have the public anon key, a signed-in diner
session, or both. They can call PostgREST, Auth, and Storage directly.
They cannot be trusted to send honest profile stats, hide flags, or
another diner's ids.

Location privacy:

- Foreground location is requested only from Discover Near me or Map, after an in-app rationale. The app does not request background location.
- The precise fix stays on the device. Nearby search sends coordinates rounded to about 1 km. The server rounds again and does not store the query point or write it to logs.
- Reverse geocoding runs on the device. The app may keep the resulting city name on the device, and the diner can change the city on Profile.
- `list_nearby_restaurants` is executable by `authenticated` only.

- Saving a receipt stores rounded coordinates only if foreground permission is already granted. Saving does not ask for permission. The database rounds every receipt coordinate and removes invalid ones.
- A restaurant coordinate requires at least three distinct visible diners in the same rounded grid cell. This applies to nearby search and the city map. Anonymous callers of the city map receive restaurants without coordinates.

What we protect:

- Receipt photos, receipt rows, line items, meal ratings, monthly
  budgets, monthly insights, personal data exports, saved dishes, and
  private profile columns (`bio`, `dietary_preferences`, `is_premium`,
  `time_zone`, `onboarded_at`)
- Moderator actions, the action log, appeals, and `hidden_at`
- Derived stats (`total_scans`, `best_value_score`, `leaderboard_rank`)
- Crash-report rows, write-rate records, and score-write records
- Score-abuse flags, except for moderators and admins
- Operations health aggregates, job-run timestamps, anonymous scan and export
  metrics, and scan refund rows

What is public by product design:

- Display name, city, country, scan count, and best calories-per-dollar
- Community posts, comments, follows, restaurant reviews, crowd prices,
  Bitter Scale aggregates, and Discover lists
- Leaderboard pages from `list_leaderboard` and the scoped diner and restaurant boards
- Restaurant comparison aggregates from `compare_restaurants`

The weekly leaderboard window, crowd price weeks, and stored Bitter
Scale scores stay global. Blocks are per viewer and apply to live
rating summaries, not to the stored aggregates.

## RLS conventions

- Every table in `public` has RLS enabled.
- Clients receive only the table privileges the app uses. `TRUNCATE`,
  `REFERENCES`, and `TRIGGER` stay revoked from `anon` and
  `authenticated`.
- `SELECT` policies name the roles that may read. Owner writes use
  `auth.uid()`.
- Private profile columns are omitted from the `users` SELECT grant.
  The owner loads the full row through `get_own_profile()`.
- `SECURITY DEFINER` functions set `search_path = public, pg_temp`.
- Functions that refresh, snapshot, clean up, or administer data are
  executable by `service_role` only, unless a client RPC is required.
  `refresh_bitter_scores_incremental()` and `refresh_bitter_scores_full()`
  stay on that list. Clients cannot read `bitter_score_dirty_cities` or
  the refresh staging tables.
  Moderator RPCs stay executable by `authenticated` and check
  `is_moderator()` in SQL. `user_roles.role` is `moderator` or `admin`.
  `is_moderator()` is true for both.
- `get_ops_health(p_days)` is a moderator/admin RPC. It returns
  aggregate counts only. Crash messages are truncated, and emails,
  UUIDs and common tokens are redacted. Stacks, user ids, scan cache payloads, and private
  profile columns stay out of the result. Clients cannot read
  `ops_job_runs` or `receipt_scan_refunds`.
- `log_scan_precheck(p_outcome)` records an anonymous pass, warn,
  override, or retake for App health. It stores no photo. A diner is
  capped at 40 records an hour. Clients cannot read `ops_metric_events`
  or `scan_precheck_rate`.
- Default EXECUTE for new `public` functions is revoked from `PUBLIC`,
  `anon`, and `authenticated`. Every client RPC is granted explicitly
  in the hardening migration. A new client RPC needs its own GRANT.
- `export_my_data()` returns only the signed-in diner's rows, including
  that diner's private profile columns. Other diners appear only as a
  public id and display name. Hidden authors keep the id and drop the
  display name. The RPC is limited to 3 calls per diner per day through
  `data_export_events`, which clients cannot read.
- RLS helpers that policies call, currently `is_user_hidden`, stay
  executable by `anon` and `authenticated`.
- Receipt images live in the private `receipt-images` bucket. Object
  paths start with the owner's user id.

## Secrets

- Supabase URL and anon key are Expo public env vars. They are not
  service-role secrets, but they still belong in `.env`, not in git.
- The service role key is for local tests and hosted admin work only.
- Vision and USDA keys stay in Supabase secrets: `VISION_API_KEY`,
  `VISION_API_BASE_URL`, `VISION_MODEL`, optional
  `VISION_FALLBACK_BASE_URL`, `VISION_FALLBACK_MODEL`,
  `VISION_FALLBACK_API_KEY`, `VISION_TIMEOUT_MS`,
  `VISION_FALLBACK_TIMEOUT_MS`, `VISION_TOTAL_BUDGET_MS`, `VISION_FREE_DAILY_CAP`,
  `VISION_PREMIUM_DAILY_CAP`, `VISION_DAILY_GLOBAL_CAP`, and
  `USDA_API_KEY`. Do not commit them, log them, or put them in
  `EXPO_PUBLIC_*`. Receipt images are sent to the configured AI
  provider. Scan tier comes from `users.is_premium` on the server.
- Do not read `.env` from app code. `lib/supabase.ts` is the only
  client bootstrap.

## Reporting a vulnerability

Report a suspected vulnerability privately to the repository owner.
Include the affected table, function, or screen, the role you used
(`anon` or a diner session), and the smallest reproduction. Do not
open a public issue for an unfixed leak of private data.

## New migration checklist

1. Add the file under `supabase/migrations` with a timestamp after the
   latest migration on `main`. Do not edit a migration that is already
   merged.
2. Enable RLS on every new public table and write least-privilege
   policies.
3. `REVOKE ALL` from `anon` and `authenticated`, then grant only the
   needed `SELECT` / `INSERT` / `UPDATE` / `DELETE` privileges.
4. Pin `search_path = public, pg_temp` on every new function.
5. Revoke `EXECUTE` from `PUBLIC`, `anon`, and `authenticated` on
   definer helpers that write, refresh, or administer. Grant client
   execute only for RPCs the app calls.
6. Check `auth.uid()` in any definer function that acts on a user.
7. Add CHECK constraints for new user-entered text, matching the
   client cap in `lib/textLimits.ts` or the feature helper.
8. Keep receipt-image policies limited to `{userId}/...` paths.
9. Run `supabase db reset`, `supabase db lint --fail-on error`, and
   the integration suite, including `integration/security-catalog.test.ts`.
