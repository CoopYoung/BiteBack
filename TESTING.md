# Testing

Bite Back has three suites. Unit tests mock Supabase. Integration tests run
`lib/api.ts` and the SQL in `supabase/migrations` against a local Supabase
stack. End-to-end tests drive the Expo web build in a browser.

## Unit

```bash
npm run test:unit
```

Covers `lib/` (score math, API queries, receipt/storage/realtime services),
`contexts/AuthContext.tsx`, and shared components. `lib/supabase.ts` is mocked
and excluded from the coverage gate; the real client is exercised by the
integration suite.

Coverage gates (statements / branches / functions / lines): **75 / 60 / 75 / 80**.

## Integration

Requires Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) 3.6.0.

```bash
npx supabase start
npm run test:integration
```

`npm run test:integration` reads `supabase status` and points the app client at
the local API. It does not use production keys.

The local stack in `supabase/config.jsonc` runs API, Auth, Postgres,
Storage, and the edge runtime. Studio, analytics, realtime, vector, and
the email inbox stay off. Realtime subscriptions are covered with mocks
in the unit suite. Scan and nutrition provider calls are covered with
mocked `fetch` in unit tests, so CI does not need real API keys.
`integration/scan-quota.test.ts` checks free and premium daily caps
against local Postgres. If `supabase functions serve` is unavailable,
the shared modules in `lib/scanLogic` still cover schema, retry, and
USDA mapping.

`supabase/seed.sql` loads two public profiles (Ada Austin, Nia New York) and
their receipts after every `supabase db reset`. They are not login accounts.
Tests that need a session sign up their own users.

What this suite checks:

- Row level security: a user cannot read or forge another user's receipts,
  cannot rename another profile, and can read the leaderboard (including the
  seed profiles). Anonymous clients can read badges and cannot insert receipts.
  Another user and an anonymous client cannot delete an unfinished draft.
  The owner can, and that delete also removes the draft's photo.
  Another user and an anonymous client cannot update or delete a saved
  receipt or its line items, and cannot call `replace_receipt_line_items`.
  The owner can, and deleting a saved receipt also removes its photo.
- `recalculate_user_stats`: a draft with total 0 does not count; saving sets
  `total_scans` and `best_value_score`; saving that receipt again leaves
  `total_scans` unchanged; a second scored receipt increments it by one;
  deleting the receipt clears the count. `leaderboard_rank` stays null.
- `list_leaderboard`: rank after a scored insert, a lower edit, and a delete
  matches the filtered board, and other users' stored ranks are not rewritten.
  Weekly rank uses receipts from the last 7 days, not the all-time best.
  The row has display name, city, score, scan count, and rank, and does not
  include bio, dietary preferences, or premium status. Limit and offset page
  that board. Anonymous clients can call it.
- Scoped leaderboards: `users.country` and `receipts.country` accept only
  ISO 3166-1 alpha-2. A saved receipt derives country from the owner and
  ignores a client-supplied receipt country. City, country, and global diner boards page, skip
  hidden diners, and drop diners the viewer blocked. The viewer rank is
  returned even when that diner is off the page. Restaurant boards keep
  Bitter Scale rows with at least 5 samples and med or high confidence.
  Anonymous clients can call the read RPCs and cannot call the country
  write helpers.
- `check_and_award_badges`: a 200 cal/$ receipt awards First Bite and Deal
  Hunter, and does not award Value Wolf (10 scans). Lowering the score
  removes Deal Hunter. Deleting the last scored receipt removes First Bite.
- Crowd prices: two line items with the same normalized name average into
  one median row. A line item on a draft with total 0 does not write
  `item_medians` or `item_price_history` until that receipt is saved.
  Editing a price keeps `sample_count` at 1. Renaming the restaurant moves
  the row. Deleting the receipt removes it.
- `delete_own_account`: removes the caller's profile, receipts, and auth user,
  and leaves other accounts alone. Anonymous calls are rejected.
- `list_restaurant_spots`: authenticated and anonymous clients can read
  aggregate restaurant scores and coordinates. The rows do not include
  receipt photos, OCR text, or user ids. A user still cannot select another
  user's receipt. Name variants group into one spot. A city argument, including
  a different case, returns that city only. Limit and offset page the list.
  A call with no arguments still returns every grouped spot.
- Restaurant and city keys: SQL `restaurant_key` and `city_key` match the
  TypeScript helpers. Reviews, favorites, crowd prices, and tag tallies treat
  "Chipotle" and "CHIPOTLE " as the same restaurant.
- Restaurant favorites: one normalized name per diner. Another diner
  cannot read or insert that row. A blank name is rejected.
- Community posts: the score is copied from the author's scored receipt.
  A like is one row per diner. The count ignores a client-supplied number.
  A diner cannot read or delete someone else's like. A comment is trimmed,
  capped at 280 characters, and stores the author's display name. The
  comment count ignores a client-supplied number. A diner can read every
  comment and can delete only their own.
- Follows: one row per diner pair. A diner cannot follow themselves or
  insert a follow for someone else. Another diner can read the row and
  cannot delete it.
- Notifications: a like, a comment, or a follow writes a row for the
  other diner. A diner's own like does not. The recipient can read the
  row and mark it read. Another diner cannot read it, insert one, or
  mark it read. Undoing a like, follow, or comment removes the matching
  unread alert and leaves a read alert. A second like or follow from
  the same diner within 24 hours does not write another row. Deleting
  the post leaves the alert with a null post. Deleting the actor's
  account removes the remaining rows. Hidden authors and blocks stay
  out of the list and the unread count.
- Notification preferences: a missing row means every category is on.
  Turning likes off skips the like insert and still stores a comment.
  Saved restaurant and dish changes default on. A dish favorite is
  owner-only. A saved restaurant or dish alerts only after 5 samples
  from 3 visible diners, and a second refresh does not write another
  row. One diner cannot trigger the alert. Saving before a reliable
  score exists does not alert when that score first appears. A change
  held back by the 7-day cooldown or the daily cap is delivered on a
  later refresh. Restaurant typical price ignores extra receipts from
  one diner past the score cap.
  Another diner cannot read the owner's row. An anonymous client cannot
  call the preference RPCs. `cleanup_read_notifications` is denied to a
  diner and deletes read rows older than 90 days for the service role.
  Account export includes the saved preferences.
- Premium: a diner update cannot set `is_premium`. The service role can.
  A display name update still saves.
- Premium checkout: the owner can read `get_my_subscription`. Another
  diner cannot read that row. Clients cannot read webhook events or call
  `apply_premium_entitlement`. The webhook handler rejects a bad secret,
  ignores a duplicate event id, grants on purchase and renewal, keeps
  access after cancellation until expiration, ignores a late expiration
  after a later renewal, and moves access on transfer. `sync-premium`
  uses a mocked RevenueCat subscriber and ignores a client premium flag.
  Account export includes the subscription record.
- Rate limits: the eleventh post in an hour is rejected, including after
  one of the ten is deleted. Concurrent posts from one diner still stop
  at ten. Comments, likes, and follows have their own caps. A write
  prunes that diner's rows older than one hour. Another diner can still
  post. A diner cannot read the write record.
- Crowd picks: `list_scanned_restaurant_names` returns distinct names
  from scored receipts and skips drafts.
- Private profile columns: another diner cannot select `bio`,
  `dietary_preferences`, `is_premium`, or `time_zone`. The owner can load those
  fields through `get_own_profile`. The diner page, feed, leaderboard,
  and notification actor names still load. An invalid `time_zone` is rejected.
  Another diner cannot select `onboarded_at`. The owner stamps it through
  `mark_onboarded` and cannot clear it with a direct update.
- Keyset paging: receipt history, the community feed, restaurant
  reviews, and notifications return the next page after a cursor
  without repeating the boundary row. History score sort still pages.
- `get_restaurant_review_summary`: count, average, and 1–5 distribution
  for a restaurant key. A city argument keeps that city only.
- `find_possible_duplicate_receipts`: same restaurant key, city key, total,
  and local day matches; the same photo hash matches on another day; another
  diner's receipt never matches; drafts are skipped; a receipt on the next
  local day does not match. Two Chicago receipts at 5:30 PM and 6:30 PM on
  the same local day match even though they fall on different UTC dates.
- Content moderation: a diner cannot report their own content. A second
  open report of the same target is rejected. Three distinct open reports
  hide the target. Other diners cannot read the hidden row. The author
  can. Hidden reviews drop out of the public list, the feed page, and
  `get_restaurant_review_summary`. A regular diner is denied on moderator
  RPCs and cannot insert `user_roles`. A moderator can hide, unhide, and
  dismiss. The twenty-first report in an hour is rejected. A blocked
  diner's posts stay hidden from the blocker. Hiding a user hides that
  diner's posts, comments, and reviews from another user and from anon,
  and drops those reviews from the summary. The author still sees their
  own rows. Unhiding restores public reads. An author cannot clear
  `hidden_at` with a direct update.
- Moderation follow-ups: hiding a review or auto-hiding a post writes one
  author notice that names the item and reason and does not include a
  reporter. A second hide of the same state does not write another notice.
  The author can appeal a hidden item once. Another diner cannot read that
  appeal. A non-moderator cannot list the action log. Moderators can read
  the log and cannot update or delete it. Restoring an appeal unhides the
  item, notifies the author, and records the decision. A moderator can
  delete their own account; the role-removal row stores a null actor.
  A hide with no reports says the item was hidden by a moderator. The
  action log returns the actor name and a short target excerpt.
- Meal ratings: a diner can rate only their own saved receipt. Drafts
  and another diner's receipt are rejected. Keys come from the receipt
  even if the client sends others. One meal rating per receipt and one
  per line item. Other diners and anon cannot read individual rows.
  Aggregates skip hidden authors and diners the caller blocked. The
  thirty-first rating insert in an hour is rejected.
- Bitter Scale: saving receipts and ratings refreshes public restaurant
  and item aggregates. Drafts do not change the sample count. Anon can
  read the score tables and cannot insert. Hiding an author drops that
  diner from the stored sample count. Blocking a diner does not change
  the stored score; the live rating summary still skips the blocked
  author.
- Score anti-gaming: the ninth rating for one restaurant in a week is
  rejected. Review and verdict weekly caps hold after the diner deletes
  the earlier row. Renaming receipts cannot free a ninth rating at a
  capped restaurant. One new diner rating several meals does not flag a
  burst. A cleared burst stays cleared when another new diner rates the
  same restaurant. A backed established rating outweighs an unbacked
  new-account rating. A client update cannot set `score_backed`, and a
  fake `image_url` leaves the receipt unbacked. A recorded scan by the
  same user marks a later save with that hash backed. An unscanned hash,
  or another diner's scanned hash, stays unbacked. One diner's fifth receipt at a restaurant does
  not raise the sample count past four of theirs plus a peer. Six
  ratings from new accounts flag the burst, drop those rows from the
  stored score, and a moderator can clear the flag. Anon cannot list
  the flags. Seed restaurant scores stay readable.
- Weekly Bitter snapshots and Discover: a score refresh upserts the
  current UTC week. Anon can read the snapshot table and cannot insert.
  A diner cannot call `snapshot_bitter_score_weeks`. Discover RPCs
  classify Go now, hidden gems, slipping, and Avoid from aggregates.
  City search matches `ILIKE` within one city and pages with limit and
  offset.
- Score refresh scale: an incremental city refresh matches a full
  rebuild for restaurant and item scores. Hidden authors drop out of
  the stored sample count. A diner cannot call
  `refresh_bitter_scores_incremental` or `refresh_bitter_scores_full`.
  Saved-item alerts still generate from `refresh_bitter_scores`.
  A scoped refresh also updates weekly history and `city_dish_scores`
  for sparse cities whose global prior changed. A concurrent receipt
  write in the same city returns without waiting on the dirty-city row.
- City dish search: `search_city_dishes` matches normalized item names in
  one city, pages with a keyset cursor, and returns dish, restaurant,
  typical price, calories, and Bitter Scale aggregates. Hidden and
  blocked authors are excluded. Anon cannot call the RPC. Clients cannot
  write `city_dish_scores`. EXPLAIN of a city item-name search uses
  `city_dish_scores_city_item_idx` or the trigram index. After a full
  reset, a receipt or rating change still refreshes `city_dish_scores`.
  An excluded rating does not count, and one diner's extra receipts stop
  at the per-user cap.
- City cold start: `get_city_progress` counts visible scored receipts,
  skips hidden authors, blocked diners, drafts, and treats unbacked
  receipts as scans that do not unlock Go/Avoid. Six scans spread across
  restaurants stay sparse. A moderator can write `city_editor_picks`
  through the RPCs. A diner cannot read the table or the author ids.
  Picks are keyed by city and country. Picks drop out of the diner
  progress payload after the city unlocks. Anon cannot call the RPC.
- Restaurant compare: `compare_restaurants` returns aggregate scores,
  typical price, calories per dollar, and shared dishes for two or three
  restaurant and city pairs. Hidden authors and blocks stay out of live
  price samples. The payload does not include receipt ids or user ids.
  Anon cannot call the RPC. The same restaurant name in two cities stays
  two rows.
- Dish detail: `get_dish_detail` returns one dish aggregate, weekly
  medians, rating averages, tags, and similar city dishes. Hidden and
  blocked authors are excluded, and a block recomputes viewer-visible
  sample counts. An excluded rating stays out of the averages. Anon
  cannot call the RPC. Clients cannot read or write `item_bitter_score_weeks`
  or call `snapshot_item_bitter_score_weeks`. Hiding or deleting the last author removes dish history,
  and a dish with only blocked contributors returns no row.
- Verdicts: keys come from an owned scored receipt. Another diner's
  receipt is rejected. One verdict per diner per restaurant, editable.
  The twenty-first verdict insert in an hour is rejected. The tally
  skips hidden authors and diners the viewer blocked. Friends' picks
  list Go verdicts from follows in the selected city. A Go verdict
  notifies a same-city follower. The recipient can read that row.
  Another diner and anon cannot. A blocked follower is not notified.
  Toggling Avoid and Go does not send a second alert. A hidden verdict
  cannot be deleted and replaced. Client `created_at` and counter
  values are ignored. Fan-out is capped at 500.
- Ops health: anon and a regular diner cannot call `get_ops_health` or
  read `ops_job_runs` or `receipt_scan_refunds`. A moderator and an
  admin receive aggregate counts. The payload does not include another
  diner's id, email, stack, or cache payload. Cleanup jobs record the
  last run. Score refresh records the last run, dirty city count, and
  a stale flag. A refunded scan increments the refunded count once.
  Diners and moderators cannot grant themselves admin. Actual cache hits and
  retained export history are counted, and error messages redact tokens.
- `app_errors`: a signed-in diner and an anonymous client can insert.
  Clients cannot read the table. Long message and stack values are
  truncated. The signed-in cap is 20 inserts an hour. An anonymous
  insert cannot spoof `user_id`. `cleanup_app_errors` is denied to a
  diner and succeeds for the service role.
- Monthly budget and insights: the owner can set a positive budget up
  to 100000 and read `get_my_monthly_insights`. Another diner cannot
  read that budget. Anon cannot call the RPCs. Drafts stay out. A
  Chicago receipt just before local midnight stays in the previous
  month. Crowd-median savings use the clamped median gap. Helpers
  `clamp_median_savings` and `monthly_budget_max` are not client RPCs.
- Scan quota: a free diner gets 10 scans and the 11th is rejected. A
  premium diner gets 100 and the 101st is rejected. A client cannot
  raise the cap by sending a premium flag or updating `is_premium`.
  `get_my_scan_quota` is owner-only. The global cap returns busy.
  `refund_receipt_scan` gives a charged scan back and is denied to a
  diner. Local `scan-receipt` requires a JWT, ignores a fake premium
  flag, and returns unavailable when `VISION_API_KEY` is unset.
  `nutrition-lookup` returns no match when `USDA_API_KEY` is unset.
- Security catalog: every public table has RLS, every SECURITY DEFINER
  function pins `search_path` with `pg_temp`, anon cannot execute
  refresh/snapshot/cleanup/admin helpers for both anon and authenticated,
  and those roles have no TRUNCATE, REFERENCES, or TRIGGER grants. An oversized display
  name is rejected. A diner cannot rewrite `best_value_score`. Anon
  cannot call `set_content_hidden`.
- Receipt photos: the `receipt-images` bucket is private. The owner can upload
  and open a signed URL. Another user and the anonymous key cannot. Deleting
  one receipt removes that object and leaves the owner's other photos. Account
  deletion removes the folder.
- Personal data export: `export_my_data` returns the caller's private
  profile columns, receipts, reviews, and tag votes, and omits another
  diner's private bio and receipts. A hidden followed diner keeps the
  id and drops the display name. Notifications hidden by a block stay
  out of the export, matching the inbox. A fourth export in a day is
  rejected. Clients cannot read `data_export_events`. Anon cannot call
  the RPC. The payload includes the caller's `score_backed` and
  `score_excluded` values and omits `score_flag_id`.
- Offline scan queue: saving the same `client_request_id` twice returns the
  first receipt, including `receipt_date`. Another diner cannot read that row
  or insert a receipt as the owner. The same client UUID on a second diner
  creates that diner's own receipt.

## End-to-end

```bash
npx supabase start
npx playwright install chromium
npm run test:e2e
```

Playwright runs against `expo export --platform web`, served on
http://127.0.0.1:8089. The export bakes in the local Supabase URL and anon key.

Why Playwright, not Detox or Maestro: this app is Expo managed and already
ships a web build (`react-native-web`, `npm run build:web`). There is no
`android/` or `ios/` project. Detox needs a native binary. Maestro needs a
simulator or emulator, which GitHub-hosted Linux runners do not provide.
Playwright runs the same sign-up, gallery, leaderboard, and profile flows in
headless Chromium on the CI runner, against the local stack. The profile
share card is captured in the browser. The e2e test stubs the Web Share API
and checks the PNG file name. The download fallback is covered by unit tests.

The native camera capture path is not what web exercises. The scan screen
offers a gallery fallback without camera permission, and the e2e test uses
that file picker. Alerts go through `lib/alert.ts`. On web a validation
message uses `window.alert`, and sign-out or account deletion uses
`window.confirm`. The scan opens a review form. The diner can correct the restaurant,
city, date, items, tax, tip, and total before confirming. A mismatch
between items + tax + tip and the total shows a hint and a one-tap
computed total. A successful save alerts, then navigates home when that
dialog is dismissed. Leaving the form keeps the unfinished draft on Home.
Opening it returns the edit form. Discard confirms, deletes that scan, and
returns home. A saved meal stays on the list. Edit opens that meal, changes
the restaurant and a line item, and save shows the new values. Delete
confirms, removes that meal, and leaves the other saved meal on Home.
Saving the same gallery photo and totals a second time shows
"Looks like you already saved this receipt". Cancel leaves the form.
View existing opens the earlier receipt. Save anyway stores the second copy.

Profile export downloads `biteback-export.json` and `biteback-receipts.csv`.
The e2e test checks both file names and the success state. Account
deletion confirms with `window.confirm`, then a later sign-in fails. The same
deletion is also covered by the integration suite. Demo mode covers the
same export path with sample data.

A second diner reports a shared post. A moderator account is granted
`user_roles` through the service role, opens the review queue from
Profile, and dismisses the report.

The offline banner appears after Playwright aborts API routes and
disappears after those routes recover and the page reloads.

After the live-stack suite, `npm run test:e2e` exports a second web
bundle with `EXPO_PUBLIC_DEMO=1` and checks that the score badge
renders on the sample receipt, restaurant page, and map. Demo mode also
checks that the dial number stays within 2px of the ring center on
Discover, the restaurant page, and the dish page. The demo suite
also goes offline, saves a receipt, confirms it appears as Pending sync,
then restores the network and checks that the receipt syncs. Discover
in demo mode opens from Home, shows the Austin Go now list and an
eight-week sparkline, searches restaurants in the selected city, and
searches sample dishes such as chicken burrito.
Demo e2e sets `EXPO_PUBLIC_SKIP_ONBOARDING=1` so existing sample flows
still land on Home. The demo dish suite opens a sample chicken burrito
from Discover dish search, checks the score dial and price trend, then
opens the restaurant and the same dish from a restaurant item row. A live-stack e2e signs up a fresh diner, skips
onboarding, and checks the empty history state.
The demo verdict suite opens a friend's Go pick, posts a Go verdict,
and checks the restaurant tally.
The demo leaderboard defaults to the sample city, then switches Global,
Country, and the restaurant board.
The demo moderation suite opens the seeded hidden-review notice, sends an
appeal, then signs in as the sample moderator, restores the appeal, and
filters the action log.
The demo score-flag suite opens a sample receipt, checks the score
badge, then signs in as the sample moderator, clears the seeded rating
burst, and confirms the flag leaves the review queue.
The demo app-health suite signs in as the sample moderator, opens App
health from the review queue, switches the period, and follows a queue
count to appeals. A regular demo diner does not see the review queue.
Legal screens: Profile opens Privacy, Terms, About, and Open-source
licenses. About shows version, build, and git commit. Delete Account
stays on Profile. Demo mode covers the same About and Privacy path.
Signed-out Login also opens Privacy and Terms. Demo App Review checks
cover the calorie estimate notice, review reporting, and the absence of
premium checkout copy.
`npm run check:store` fails if a camera or photo permission string is
missing, if the iOS privacy manifest is incomplete, or if unused
permissions appear. `npm run release:check` is a separate release-time
gate for placeholder bundle IDs, legal contact copy, production
`EXPO_PUBLIC_` env, and demo mode. CI does not run `release:check`.
The demo insights suite sets a monthly budget, checks spend and the
progress bar, confirms the home nudge when projected spend exceeds
that budget, and leaves poor-value meals off the best-value list.
The demo notifications suite opens sample alerts, groups two likes,
opens notification settings, toggles likes, and marks all as read.
The demo saved-item suite opens a dish score alert, lands on the dish
page, and checks the saved-changes toggle.
The demo scan suite reads a canned receipt, saves estimated calories,
covers the manual fallback when the sample scan cannot read the photo,
warns when extraction confidence is low, and blocks a scan when the demo
quota is used up.
The demo paywall suite opens Premium from Profile, shows monthly and
annual sample prices, restores, opens Terms and Privacy, completes a
demo subscribe that never charges, and opens the paywall from picks and
the scan-limit link.
The demo cold-start suite opens Discover, switches to sparse Boise,
checks city progress, editor picks, and Austin as a fallback, then
saves a first Boise scan and checks the first-city note.
The demo restaurant-compare suite switches Compare to restaurants, searches
Austin, compares Crowd Kitchen and Quiet Gem, checks a shared dish, reloads
the URL, and starts a comparison from a saved restaurant on Profile.
The demo Q27 suite slides the tab indicator, checks the dish title and
band-colored weekly bars, confirms Go/Avoid buttons are 44pt and equal
width, saves a restaurant to raise a glass toast above the tab bar,
dismisses a notification row, and checks that flexed lists stay inside
the screen above the tab bar.
The demo score-refresh suite opens Discover and checks that scored
restaurants still render.
The demo Q30 suite shows scan photo tips, opens a preview of a generated
receipt, warns on a blurry generated photo, retakes, then scans a sharp
generated receipt. Gallery scan helpers confirm the preview before review.

## Score refresh benchmark

Not run in CI. After `npx supabase start`:

```bash
node scripts/benchmark-score-refresh.mjs --receipts=30000,100000
```

The seed writes `bench_*` profiles, receipts, line items, ratings, and
saved restaurants/dishes. The script prints full and incremental refresh
timings.

## Receipt eval harness

The unit suite mocks the vision provider. To score a real photo on a machine
that has a vision key, run the shared `lib/scanLogic` pipeline:

```bash
export VISION_API_KEY=...
export VISION_MODEL=grok-4.20-0309-non-reasoning
# optional: VISION_API_BASE_URL VISION_FALLBACK_MODEL USDA_API_KEY
node --import ./scripts/eval-ts-loader.mjs scripts/eval-receipt.mjs \
  /path/to/receipt.jpg \
  scripts/fixtures/receipts/whataburger-2023-02-04.expected.json
```

The script prints a field-by-field diff, pass/fail counts, latency, and token
usage. It also writes the raw model JSON to `eval-runs/` (gitignored) so a
failed read can be checked offline. Do not commit receipt photos or those
dumps. `USDA_API_KEY` defaults to `DEMO_KEY`.

## CI

`.github/workflows/ci.yml` runs, on every pull request and on pushes to `main`:

1. **unit** — `npm run lint`, `npm run typecheck`, `npm run test:unit`
2. **integration** — `supabase start`, `supabase db reset`, `supabase db lint --fail-on error`, then `npm run test:integration`
3. **e2e** — `supabase start`, Playwright Chromium, then `npm run test:e2e`

Lint, typecheck, unit, and integration run on `ubuntu-latest`. End-to-end runs on `ubuntu-24.04` because Playwright 1.57 cannot install Chromium on the current `ubuntu-latest` image (26.04). Every job uses Node 22.

## Known gaps

Auth screens still render sign-in and sign-up errors as text on the form.
Other alerts go through `lib/alert.ts`. Scan counts are derived by
`recalculate_user_stats`, and public functions set
`search_path = public, pg_temp`.
