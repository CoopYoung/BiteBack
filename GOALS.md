# GOALS.md — Bite Back Session Goals & Backlog
# Agent: read at session start, update at session end.
# Developer: this is your primary control surface.

---

## How to Use This File

Fill in goals before each session. The agent works through them in
priority order (P0 → P1 → P2) and updates this file when done.

When writing goals, be specific about:
- Which screen or component is affected
- What the acceptance criteria is
- Any Supabase tables or API functions involved

**Priority levels:**
- `P0` — Must complete this session, blocks other work
- `P1` — Should complete once P0s are done
- `P2` — Do only if tokens and time allow
- `BLOCKED` — Cannot proceed — reason documented below

---

## Current Sprint Goals

### P0 — Critical

- [x] **Q32 premium subscription checkout** — see Completed.
- [x] **Q38 city cold start** — see Completed.

- [x] **Q34 App Store Review Guidelines readiness** — see Completed.

- [x] **Q29 make score refreshes scale** — see Completed.

- [x] **Q33 EAS build and App Store submission setup** — see Completed.

- [x] **Q30 receipt photo pre-check before a paid scan** — see Completed.

- [x] **Q31 compare restaurants side by side** — see Completed.

- [x] **Q28 saved restaurant and dish alerts** — see Completed.

- [x] **Q26 receipt extraction across restaurants and poor photos** — see Completed.

- [x] **Q24 receipt scan accuracy hardening** — see Completed.

- [x] **Q25 center score dial and trim Bitter Scale wording** — see Completed.

- [x] **Q22 dish detail page** — see Completed.

- [x] **Q21 operations health dashboard** — see Completed.

- [x] **Q20 modern visual redesign** — see Completed.

- [x] **Q17 citywide dish search** — see Completed.

- [x] **Q18 personal data export** — see Completed.

- [x] **Q16 UI polish follow-ups** — see Completed.

- [x] **Q13 accessibility, performance, and UI polish** — see Completed.

- [x] **Onboarding and empty states** — see Completed.

- [x] **Security audit and CI hardening** — see Completed.
- [x] **Three-level test environment** — unit, local Supabase integration, Playwright e2e, CI, TESTING.md. See Completed.
- [x] **Receipt spinner and coalesced realtime reloads** — see Completed.
- [x] **Unfinished draft lifecycle** — see Completed.
- [x] **Saved receipt edits** — see Completed.
- [x] **Leaderboard ranks at read time** — see Completed.
- [x] **API modules behind one entry point** — see Completed.
- [x] **Searchable scan history** — see Completed.
- [x] **Week in review** — see Completed.
- [x] **Restaurant page** — see Completed.
- [x] **Password reset** — see Completed.
- [x] **Community scores** — see Completed.
- [x] **Compare two meals** — see Completed.
- [x] **Like a community post** — see Completed.
- [x] **Pre-save receipt review** — see Completed.

### P1 — Important

(All completed.)

### P2 — Optional This Session

(All completed.)

- [x] **Review follow-ups for notifications, premium, crowd picks, and rate limits** — see Completed.
- [x] **Restaurant and city keys, city-paged map spots, and query indexes** — see Completed.
- [x] **Paging and server-side review summaries** — see Completed.
- [x] **Drop the redundant Node 20 Test workflow and stub navigator in share-image tests** — see Completed.
- [x] **Warn before saving a duplicate receipt** — see Completed.
- [x] **Content moderation for posts, comments, reviews, and profiles** — see Completed.
- [x] **Local calendar day instead of the UTC day** — see Completed.
- [x] **Production resilience: boundaries, offline banner, retries, and error logs** — see Completed.
- [x] **Multi-dimension meal ratings** — see Completed.
- [x] **Bitter Scale** — see Completed.
- [x] **Offline scan queue** — see Completed.
- [x] **Weekly Bitter Scale trends and Discover Go/Avoid** — see Completed.
- [x] **Lightweight Go/Avoid verdicts** — see Completed.
- [x] **City and country leaderboards** — see Completed.
- [x] **Monthly budget and insights** — see Completed.
- [x] **Moderation follow-ups: notices, action log, and appeals** — see Completed.
- [x] **Notification preferences and cleanup** — see Completed.

---

## Backlog (Future Sessions)

Ordered roughly by priority. Move items up when ready.

### Near-term
Competitive gaps that stay inside the approved packages, in order:
- [x] **Searchable scan history** — see Completed.
- [x] **Week in review** — see Completed.
- [x] **Restaurant page** — see Completed.
- [x] **Password reset** — see Completed.
- [x] **Community scores** — see Completed.
- [x] **Compare two meals** — see Completed.
- [x] **Like a community post** — see Completed.
- [x] **Sort scan history** — see Completed.
- [x] **Current streak** — see Completed.
- [x] **Favorite restaurants** — see Completed.
- [x] **Dietary preferences** — see Completed.
- [x] **Comments on community posts** — see Completed.
- [x] **Follow diners** — see Completed.
- [x] **Own posts** — see Completed.
- [x] **Diner page** — see Completed.
- [x] **Notifications** — see Completed.
- [x] OCR integration — replaced by the scan-receipt vision Edge Function. See Agent Notes.
- [x] Nutritionix API — replaced by USDA FoodData Central through nutrition-lookup. The local catalog remains a fallback.
- [x] Advanced food item matching — fuzzy catalog match plus line-item entry and typical-price lookup
- [x] Social sharing — Instagram/TikTok image card (view-shot + expo-sharing; web downloads or uses the Web Share API)

### Medium-term
- [x] Real-time multi-user sync — leaderboard, badges, receipts, posts, profile, and open receipt
- [x] Maps integration — nearby best-value restaurants from receipt coordinates
- [x] Predictive price analysis — weekly trend per restaurant/item on results
- [x] Crowdsourced restaurant reviews — one review per diner on the receipt screen

### Long-term
- [x] **Premium gating** — see Completed. Checkout is Q32.
- [x] **Crowd recommendations** — see Completed. A trained model stays blocked: no ML package is approved.
- [x] **API rate limiting** — see Completed.
- [x] GDPR data export and deletion flows (CCPA compliance) — client export/delete; deletion RPC is in the schema-gaps migration

---

## Completed ✓

- [x] **Q32 premium subscription checkout** — 2026-12-30
  Notes: Profile, the scan-limit message, and the picks cap open a custom
  paywall. RevenueCat public SDK keys configure the client. The signed-in
  Supabase user id is the RevenueCat app user id. `revenuecat-webhook`
  verifies the Authorization secret, stores event ids, and updates
  `users.is_premium` with the service role. `sync-premium` reads the
  RevenueCat subscriber and ignores a client premium flag. Web shows
  that purchases need the iOS and Android app. Demo mode uses a fake
  paywall that never charges. Apply
  `20261230210000_premium_subscriptions.sql`,
  `20261230211000_export_subscription.sql`, then
  `20261230212000_premium_review_fixes.sql`. Deploy the webhook with
  `--no-verify-jwt` and set `REVENUECAT_WEBHOOK_AUTH` and
  `REVENUECAT_SECRET_API_KEY`.
  `npx expo install` resolved `react-native-purchases@11.1.1` because
  12.x requires React Native 0.88 / Expo SDK 58.
  Merged main after Q29, Q30, Q33, and Q34. Kept App Review legal links
  and AI disclosure, EAS release checks, and the paywall links.
  Review fixes: webhook events apply in timestamp order, refunds revoke
  premium, a failed apply is retried, scan quota lapses at expires_at,
  anonymous RevenueCat ids resolve through aliases, transfer copies the
  source expiry, and Restore reports premium only after the server sync.

- [x] **Q38 city cold start** — 2026-12-30
  Notes: Sparse cities show aggregate scan/diner progress toward the
  existing 5-sample / 2-diner Go/Avoid floor, a Scan a receipt action,
  and a biteback:// invite. Empty cities offer same-country fallbacks
  by backed scan volume, country/global boards, and the diner's own
  stats. Restaurant and dish pages below the sample floor show Be the
  first without inventing scores. The first scored scan in a city
  shows a reduced-motion-aware note. Moderators can add labeled
  Editor's picks with no scores. Demo city: Boise. Migration:
  `20261230200000_city_cold_start.sql`.
  Review fixes: Discover cold start scrolls inside the list, unlock
  follows the server, editor picks are RPC-only and keyed by city and
  country, and the offline cache is per user.
  Lint 0 errors, tsc clean, unit 1021, integration 184, Playwright 21 live + 34 demo.

- [x] **Q34 App Store Review Guidelines readiness** — 2026-12-30
  Notes: Signed-out Privacy and Terms, clearer third-party AI vision
  disclosure, calorie estimate notices, UGC filtering, report actions on
  receipt reviews and diner posts, storage-safe account deletion, and
  removal of premium checkout copy. Guest browse of Discover and
  leaderboards stays documented: the auth gate still requires sign-in.
  Apply `20261230160000_ugc_content_filter.sql`. See
  `docs/app-review-audit.md`.
  Lint 0 errors, tsc clean, unit 998, integration 179, Playwright 21 live + 31 demo
  after merging Q29 main.

- [x] **Q29 make score refreshes scale** — 2026-12-30
  Notes: Full refresh at 30k receipts was ~151s, almost all in nested
  percentile work. Compute is now set-based and upserts score rows.
  Writes mark dirty cities and refresh when the lock is free.
  `refresh_bitter_scores_incremental()` catches dirty cities.
  `refresh_bitter_scores_full()` rebuilds everything. Saved-item alerts
  still run inside `refresh_bitter_scores()`. Apply
  `20261230120000_score_refresh_scale.sql`. Hosted: schedule incremental
  every 5 minutes and a nightly full rebuild.
  After timings: 30k full ~5.5–7.9s, 100k full ~12–16s.
  Lint 0 errors, tsc clean, unit 981, integration 177.
  After merging Q30, apply `20261230149000_ops_health_score_refresh_precheck.sql`
  so App health keeps both photo pre-check counts and score-refresh fields.

- [x] **Q33 EAS build and App Store submission setup** — 2026-12-30
  Notes: `eas.json` adds preview and production profiles, remote app
  versioning, and a submit profile with a placeholder App Store Connect
  id. `app.config.ts` keeps `app.json` as the static source of truth and
  reads bundle id, Android package, and EAS project id from env, with
  the current placeholders as fallbacks. `eas init` should write the
  non-secret project id into `app.json`. EAS commands pin
  `eas-cli@16.32.0` to match `eas.json`. iOS export compliance, privacy
  manifests, and phone-only `supportsTablet` are set. `npm run
  release:check` is a release-time gate and is not in default CI.
  Store listing drafts, reviewer-account steps, and demo screenshots
  live under `store/`. No migration. Placeholder bundle IDs, company
  name, contact email, privacy/support URLs, Apple enrollment, EAS
  login, and a Google Maps key for standalone Android maps still block
  store submission. A development client profile stays out until the
  owner approves `expo-dev-client`.
  Lint 0 errors, tsc clean, unit 980, integration 173, Playwright 21 live + 29 demo
  after rebasing onto Q30 main and the review fixes.

- [x] **Q30 receipt photo pre-check before a paid scan** — 2026-12-30
  Notes: Scan shows framing tips and a preview with rotate and crop.
  On-device checks warn on tiny, blurry, dark, washed-out, or shadowed
  photos, with Retake or Use anyway. Thresholds follow the PR #81
  degradation table: warn below 320 px long edge (down300), sharpness
  under 18 (blur1/blur2), overexposed only when bright and contrast is
  under 0.3, and no cropped warning because close readable shots fill
  the frame. Scan, permission, and preview screens scroll on short
  viewports. Apply `20261230130000_scan_precheck_metrics.sql`.
  Lint 0 errors, tsc clean, unit 967, integration 173, Playwright 21 live + 29 demo
  after merging Q31 main and the photo-check review fixes.

- [x] **Q31 compare restaurants side by side** — 2026-12-30
  Notes: Compare keeps the existing meal mode and adds a Restaurants
  switch. Diners pick two or three places from saved restaurants,
  history, or city search. The restaurant page and Profile saved list
  can start a comparison. The screen shows score, taste, quality, value,
  typical price, calories per dollar, trend, sample size, confidence,
  and shared dishes. A deterministic recommendation marks ties and
  withholds a confident winner when data is missing or low-confidence.
  Same-name restaurants stay distinct by city. Web keeps mode and picks
  in the URL. Apply `20261230140000_compare_restaurants.sql`. No new
  hosted schedule. No personal-data table was added.
  Lint 0 errors, tsc clean, unit 951, integration 172, Playwright 21 live + 28 demo.
  Review follow-up: typical price and calories per dollar stay hidden
  until two priced receipts exist, receipt lookups use the restaurant
  and city keys directly, and an empty city search says no restaurants
  were found.

- [x] **Q28 saved restaurant and dish alerts** — 2026-12-29
  Notes: Diners can save a dish from its page. A saved restaurant or
  dish writes an in-app alert when the rating band moves or the typical
  price changes by at least 15% and $1. Alerts need 5 samples, 3
  distinct visible diners, and medium or high confidence. The first
  reliable score sets a baseline and does not alert. Cooldown is 7
  days per item, with a cap of 8 saved-item alerts per diner in 24
  hours. A change held back by the cooldown or the cap stays pending.
  Restaurant typical price uses the same per-diner receipt cap as the
  score. The new Saved restaurant and dish changes toggle is on by
  default. Tapping an alert opens the restaurant or dish page. Apply
  `20261230110000_saved_item_alerts.sql` and
  `20261230111000_export_saved_items.sql`. No extra hosted schedule:
  generation runs after score refresh.
  Lint 0 errors, tsc clean, unit 942, integration 170, Playwright 21 live + 27 demo.

- [x] **Q27 motion and layout polish** — 2026-12-29
  Notes: Stacked frosted toasts, skeleton cross-fades, row exit motion,
  and a sliding tab-bar indicator. Dish titles keep a trailing
  parenthetical together, weekly score bars use the band color, and the
  restaurant calories block and Go/Avoid buttons are tighter. No
  migration. Scan and results screens were left alone.
  Lint 0 errors, tsc clean, unit 939, integration 161, Playwright 21 live + 26 demo
  after merging receipt extraction main.
  Review follow-up: flexed skeleton content stays inside the screen, overlapping
  row exits finish independently, notification dismiss is compact and persisted,
  and the tab bar keeps tab semantics plus web links.

- [x] **Q26 receipt extraction across restaurants and poor photos** — 2026-12-29
  Notes: Scan validation keeps purchased food items, attaches modifiers,
  preserves discounts, and drops payment, deposit, and running-subtotal
  lines. Arithmetic accepts tax-inclusive totals and optional tips, and
  retries only a real miss on the primary model. Printed dates stay null
  when none is printed, and day-first receipts are not forced through a
  US month/day parse. Faded JPEGs are contrast-stretched; low confidence
  asks the diner to check items or retake the photo. USDA rejects Combo
  and sauce-to-wrap misses. No migration. Redeploy `scan-receipt` and
  `nutrition-lookup`. Built on #79, now merged to main as `dd250a4`.
  Lint 0 errors, tsc clean, unit 923, integration 161, Playwright 21 live + 23 demo.
  Review follow-up: deskew is off, faded quality is measured before contrast
  stretch, comps stay on the item prices and are not also folded, top-level
  discount is read, cash and glass-deposit lines are dropped, and cached
  scans are filtered again. The eval script writes raw model JSON to
  gitignored `eval-runs/`. Payment words drop a line only when the rest
  is a payment description or amount, so Tender Chicken and Bar Nuts stay.
  Review asks the diner to confirm the date when the model marks it
  illegible or the normalized date disagrees with dateAsPrinted.

- [x] **Q24 receipt scan accuracy hardening** — 2026-12-29
  Notes: Vision extraction asks for printed restaurant names, ISO dates,
  city-only, line totals, and modifiers. Inconsistent arithmetic retries
  once without a second quota charge. USDA matching ignores size tokens,
  converts per-100 g values, and rejects condiment-to-candy misses. Free
  items save and stay out of price medians. Receipts older than a year
  save with a warning. Apply, in order:
  `20261230070000_keep_free_line_items.sql`,
  `20261230071000_scan_usage_and_nutrition_misses.sql`,
  `20261230072000_ops_health_scan_cost.sql`. Redeploy `scan-receipt` and
  `nutrition-lookup`. Eval harness: `scripts/eval-receipt.mjs`.
  Lint 0 errors, tsc clean, unit 872 after merging Q25 main.

- [x] **Q25 center score dial and trim Bitter Scale wording** — 2026-12-29
  Notes: RollingDigits sizes from the visible drum, not a mismatched
  measure string, so 1-, 2-, and 3-digit scores sit in the ring center.
  List rows show the band-colored score and band name. The how-it-works
  copy stays on onboarding, About, and the restaurant info sheet.
  No migration.
  Lint 0 errors, tsc clean, unit 837, integration 155, Playwright 41.

- [x] **Q22 dish detail page** — 2026-12-29
  Notes: `/(tabs)/dish` loads `get_dish_detail(city, restaurant, item)`.
  The page shows typical price and calories with ranges, calories per
  dollar, Bitter Scale, weekly price bars, ratings, tags, and up to 5
  cheaper or better-value similar dishes. Blocks recompute viewer-visible
  price, calories, and sample counts. Hidden authors, `score_excluded`
  ratings, and per-user caps stay out. Discover dish rows and restaurant
  item rows open the page. Apply `20261230050000_dish_detail.sql`, then
  `20261230051000_dish_detail_review_fixes.sql`.
  Merged origin/main after Q21 and Q23. `20261230050000_dish_detail.sql`
  still sorts after `20261230041000`. The dish page uses the Bitter Scale
  dial, glass cards, GrowBar history, and motion wrappers. Review fixes
  hide fully blocked dishes, keep weekly history off the client table
  grant, and return to the opening screen. Lint 0 errors, tsc clean,
  unit 838, integration 158, Playwright 21 live + 19 demo.

- [x] **Q23 glass, gloss, and motion polish** — 2026-12-29
  Notes: Glass tab bar, headers, sheets, and Discover share card.
  Aurora on Home and onboarding. Dial fills once, counts up, and no
  longer shows a visible Bitter Scale label. Reduced motion ships with
  every animation. No migration.

- [x] **Q21 operations health dashboard** — 2026-12-29
  Notes: Moderators and admins open App health from the review queue.
  `get_ops_health(p_days)` returns aggregate counts only. Apply
  `20261230040000_ops_health.sql`. Demo mode shows sample numbers for
  `moderator@` and `admin@`.
  Restyled onto the redesign Card, StatTile, Chip, and theme tokens.
  Lint 0 errors, tsc clean, unit 819, integration 149, Playwright 21 live + 17 demo.

- [x] **Q20 modern visual redesign** — 2026-12-29
  Notes: Layered near-black surfaces, restrained accent, neutral links,
  Bitter Scale dial on receipt, restaurant, and Discover share card.
  Home uses a summary card and list rows. Profile is left-aligned with
  grouped settings. No migration.

- [x] **Q17 citywide dish search** — 2026-12-30
  Notes: Discover search switches between restaurants and dishes.
  `search_city_dishes` matches normalized item names in one city, pages
  with a keyset cursor, and returns aggregates only. Hidden and blocked
  authors are excluded. Filters cover max price, min calories, last 30
  or 90 days, and vegetarian tags when the profile supports that.
  Apply `20261230000000_city_dish_search.sql`,
  `20261230001000_city_dish_search_review_fixes.sql`, and
  `20261230028000_city_dish_search_anti_gaming.sql`. The last file
  restores the dish rebuild hook after the anti-gaming score migrations
  and skips excluded ratings and receipts past the per-user cap.
  Lint 0 errors, tsc clean, unit 801, integration 147, Playwright 36.

- [x] **Q18 personal data export** — 2026-12-30
  Notes: Profile Export my data calls SECURITY DEFINER `export_my_data()`.
  The JSON includes the caller's private profile columns and own content.
  Other diners appear only as public id and display name. Hidden authors
  drop the display name. Exports are capped at 3 per day in
  `data_export_events`. Native writes JSON and a receipts CSV to the
  cache directory and opens the share sheet. Web downloads both files.
  Apply `20261230010000_export_my_data.sql`,
  `20261230015000_export_notification_blocks.sql`, and
  `20261230029000_export_score_flags.sql`.

- [x] **Q19 Bitter Scale anti-gaming protections** — 2026-12-29
  Notes: Daily and weekly caps on ratings, reviews, and verdicts.
  Backed receipts weigh more than unbacked ones. Accounts under 24h or
  with fewer than 2 scored receipts weigh 0.4. One diner contributes at
  most 4 receipts and 4 ratings to one restaurant score. Bursts of 6
  new-account ratings in 2 hours are flagged, excluded from refresh,
  and reviewed on the moderation queue and action log. Apply, in order:
  `20261230020000_score_write_limits.sql`,
  `20261230021000_bitter_score_weighting.sql`,
  `20261230022000_score_burst_moderation.sql`,
  `20261230025000_score_anti_gaming_review_fixes.sql`,
  `20261230026000_receipt_score_backed.sql`,
  `20261230027000_score_backed_from_scan_hash.sql`.
  A successful scan records the user and image hash so a later save
  marks the receipt backed even when the row did not exist yet.
  Review follow-up: weekly caps survive receipt renames, burst detection
  counts distinct diners and leaves cleared flags alone, and backing
  uses server-set `score_backed`.

- [x] **Q16 UI polish follow-ups** — 2026-12-29
  Notes: Card gaps on Profile, receipt detail, History, and the diner
  page. Follow is primary and Block is a quiet action. Home and Profile
  label the best score as Best cal/$. Discover labels Bitter Scale and
  demo sparklines vary by week. Best-value meals skip scores under
  50 cal/$. Compare hint wraps under the title, and end/limit states
  are not green. Demo scan quota blocks at 0 and hides the photo-store
  retry copy. Calorie estimates sit on the item with USDA, matched, or
  manual labels. Review counts use gray200. Onboarding steps 1-3 center
  the card. Automatic hides are labeled separately from a deleted
  moderator. A scan limit still allows entering a receipt by hand.
  Apply `20261229230000_insights_best_value_threshold.sql`
  and `20261229231000_moderation_action_automatic.sql`.
  Tests after merging notification preferences: 765 unit, 128 integration, 34 Playwright.

- [x] **Notification preferences and cleanup** — 2026-12-29
  Notes: Diners can turn likes, comments, follows, friends' Go verdicts,
  Bitter Scale or restaurant trend changes, and budget reminders on or
  off. Defaults stay on. Moderation and account-security notices are
  always stored. The server skips disabled categories and writes at most
  one alert per actor, action, and target in 24 hours. The list groups
  similar alerts, shows unread state, and can mark all as read. Tapping
  an alert opens the item, or says it is gone. Read alerts older than 90
  days are deleted by `cleanup_read_notifications()`. Apply, in order:
  `20261229220000_notification_preferences.sql`,
  `20261229221000_notification_delivery.sql`,
  `20261229222000_notification_retention.sql`,
  `20261229223000_notification_review_fixes.sql`.
  Lint 0 errors, tsc clean, unit 757, integration 127, Playwright 32.

- [x] **Moderation follow-ups: notices, action log, and appeals** — 2026-12-29
  Notes: Hiding or unhiding a post, comment, review, or verdict writes one
  author notice with the reason category and appeal path. Reporter
  identities stay out of the notice. `moderation_actions` is append-only.
  Authors can appeal a hidden item once. Apply, in order:
  `20261229190000_moderation_notices.sql`,
  `20261229191000_moderation_actions.sql`,
  `20261229192000_content_appeals.sql`,
  `20261229193000_moderation_log_account_delete.sql`,
  `20261229194000_moderation_notice_and_log_details.sql`.
  Appeals, the review queue, the action log, and notices use ScreenHeader,
  ListRow, the shared spacing scale, and 44pt targets.

- [x] **Q13 accessibility, performance, and UI polish** — 2026-12-29
  Notes: Shared spacing, type, and radius tokens; Ionicons; Bitter Scale
  as the primary verdict; calories per dollar as a plain metric; tab
  labels; safe-area padding; Discover and Leaderboard filters in the URL;
  demo receipt totals, tags, notifications, and sparklines. Review
  follow-up: receipt and restaurant pages lead with the Bitter Scale
  score and band; ListRow and ScreenHeader are used on settings, lists,
  and screen titles; review breakdown stays on one line. Merged
  release-readiness main and kept the BiteBack name. No migration.
  Lint 0 errors, tsc clean, unit 702, integration 108, Playwright 28.

- [x] **Vision receipt scan and USDA calorie lookup** — 2026-12-29
  Notes: `scan-receipt` reads a photo through an OpenAI-compatible
  vision API. `nutrition-lookup` uses USDA FoodData Central. Keys stay
  in Supabase secrets. Free diners get 10 scans a day, premium 100,
  from `users.is_premium`. A failed scan still opens manual review.
  Apply `20261229180000_receipt_scan_and_nutrition.sql`.
  Lint 0 errors, tsc clean, unit 701, integration 115, Playwright 28.

- [x] **Release readiness** — 2026-12-29
  Notes: `app.json` is the source of truth for version `1.0.0` and
  build `1`. `app.config.js` spreads that file and injects the git
  commit. About shows version, build, and commit. Profile opens draft
  Privacy, Terms, About, and Open-source licenses. Delete Account stays
  on Profile. Store config uses the BiteBack name, lowercase slug and scheme, splash,
  placeholder bundle IDs, and camera/photo permission strings. No
  migration. See RELEASING.md and CHANGELOG.md.
  Lint 0 errors, tsc clean, unit 690, integration 108, Playwright 28.

- [x] **Monthly budget and insights** — 2026-12-29
  Notes: Optional monthly food budget lives in owner-only `user_budgets`
  with a positive CHECK and a 100000 max. Writes go through
  `set_my_monthly_budget()`. `get_my_monthly_insights(month)` returns
  spend, pace, receipt count, average cal/$, average Bitter Scale,
  clamped savings versus `item_medians`, and the top 3 meals for the
  diner's local month. Drafts are skipped. Home shows a banner when
  projected spend exceeds the budget. Apply
  `20261229170000_monthly_budget_insights.sql`.
  Lint 0 errors, tsc clean, unit 678, integration 107, Playwright 26.

- [x] **Onboarding and empty states** — 2026-12-29
  Notes: First-run onboarding is four steps, skippable, and asks for
  city and country on the last step. Completion is stored in private
  `users.onboarded_at` via `mark_onboarded()` and locally. Demo mode
  shows it once per session unless `EXPO_PUBLIC_SKIP_ONBOARDING=1`.
  Shared `EmptyState` covers the listed empty screens. Home, Discover,
  and leaderboard lists use skeletons. Apply
  `20261229160000_onboarded_at.sql`.
  Lint 0 errors, tsc clean, unit 648, integration 104, Playwright 25.


The agent moves finished items here with date, commit hash, and notes.

- [x] **Lightweight Go/Avoid verdicts** — 2026-12-29, commit 289d829
  Notes: Verdicts reuse `posts` with a `verdict` column. Keys are derived
  server-side. One editable verdict per diner per restaurant. Tally and
  Friends' picks are SECURITY DEFINER reads. A same-city Go notifies
  followers. Apply `20261229150000_restaurant_verdicts.sql`.
  Lint 0 errors, tsc clean, unit 635, integration 99, Playwright 24.

- [x] **City and country leaderboards** — 2026-12-29
  Notes: `users.country` and `receipts.country` store a nullable ISO
  3166-1 alpha-2 code. Receipt country is copied at save time from the
  receipt or the diner. Existing rows stay null. The leaderboard switches
  Global / Country / City, Diners / Restaurants, and Weekly / All Time.
  Weekly diner rank uses the UTC Monday. Restaurant boards keep Bitter
  Scale rows with at least 5 samples and med or high confidence. Read
  RPCs page with a bound, skip hidden diners, drop blocked diners, and
  return the viewer's rank. Apply
  `20261229140000_city_country_leaderboards.sql`.
  Receipt country is derived server-side from the owner. Apply
  `20261229141000_receipt_country_server_derived.sql`.
  Lint 0 errors, tsc clean, unit 620, integration 92, Playwright 23.

- [x] **Security audit and CI hardening** — 2026-12-29
  Notes: Least-privilege grants, locked profile stats, text CHECK
  constraints, client EXECUTE tightened, bitter refresh rewritten as
  CTEs so `supabase db lint --fail-on error` passes. Apply
  `20261229130000_security_hardening.sql`. See SECURITY.md.
  Text cleanup drops unique keys that capping would collide, then
  restores them. Default EXECUTE for new functions stays off for
  client roles. Lint 0 errors, tsc clean, unit 609, integration 88,
  Playwright 22.

- [x] **Weekly Bitter Scale trends and Discover Go/Avoid** — 2026-12-29, commit b309945
  Notes: `restaurant_bitter_score_weeks` stores one aggregate snapshot per
  restaurant, city, and UTC Monday. `snapshot_bitter_score_weeks` is
  service-role only. Score refreshes upsert the current week for the
  affected cities. Discover is reachable from Home, defaults to the
  diner's city, and lists Go now, Hidden gems, Slipping, and Avoid from
  SECURITY DEFINER aggregate reads. Sparklines use the existing
  `react-native-svg` dependency. The Top 5 card shares with
  react-native-view-shot and expo-sharing; web downloads or copies text.
  City search is paged `ILIKE` with escaped literal characters and a `pg_trgm` index. Apply
  `20261229125000_bitter_weekly_discover.sql`.
  Lint 0 errors, tsc clean, unit 602, integration 83, Playwright 21.

- [x] **Offline scan queue** — 2026-12-29, commit a39e9bc
  Notes: A receipt save that fails offline or on a network error is stored
  locally instead of being lost. Native uses a JSON file and a copied photo
  under documentDirectory; web uses localStorage. Each entry has a
  client_request_id. A retried insert returns the existing receipt.
  Sync reruns the duplicate check. History shows Pending sync with Retry
  and Delete. Auto-sync runs when connectivity returns and when the app
  comes to the foreground, with exponential backoff and a manual retry
  after 3 failures. The queue is keyed by user id. receipt_date,
  corrections, and line items survive the round trip. Apply
  `20261229124000_offline_scan_queue.sql`.
  Lint 0 errors, tsc clean, unit 572, integration 78, Playwright 20.

- [x] **Bitter Scale** — 2026-12-29, commit bbf2044
  Notes: A 0–100 restaurant and item score combines city calories-per-dollar
  percentile, taste, quality, portion, would-order-again, and consistency.
  Missing components re-normalize the weights. Scores shrink toward the city
  mean, or the global mean when the city is sparse. Stored aggregates live in
  `restaurant_bitter_scores` and `item_bitter_scores` and refresh from receipt,
  line-item, rating, and hidden-author triggers. Hidden authors are excluded.
  Blocks stay on the live rating summaries because they are per-viewer.
  Apply `20261229123000_bitter_scale.sql`.
  Lint 0 errors, tsc clean, unit 547, integration 75, Playwright 19.

- [x] **Multi-dimension meal ratings** — 2026-12-29, commit 84c2c1f
  Notes: Diners can rate taste, quality, and portion on a saved receipt,
  plus would-order-again and an optional note. Item ratings use the same
  `LOWER(TRIM(item_name))` key as crowd prices. Keys are copied from the
  receipt. Individual rows stay private; restaurant and item summaries
  skip hidden and blocked authors. Apply `20261229122000_meal_ratings.sql`.
  A follow-up Bitter Scale can aggregate these dimensions.
  Lint 0 errors, tsc clean, unit 527, integration 72, Playwright 18.

- [x] **Production resilience: boundaries, offline banner, retries, and error logs** — 2026-12-29, commit 870d617
  Notes: Root and per-screen error boundaries show Try again and Go home.
  Error detail is development-only. Connectivity comes from fetch outcomes
  and, on web, navigator online/offline events. Idempotent reads retry up
  to 3 times. Writes do not. Crash reports insert into `app_errors`.
  Clients cannot read that table. Apply `20261229121000_app_errors.sql`.
  Lint 0 errors, tsc clean, unit 514, integration 68, Playwright 17.

- [x] **Local calendar day instead of the UTC day** — 2026-12-29, commit d87e5b8
  Notes: Diner-facing days use the device local calendar. `users.time_zone`
  stores the IANA name, stays private, and is rejected when it is not in
  `pg_timezone_names`. Duplicate matching, streaks, consecutive-day badges,
  and week in review follow that local day. `receipt_date` still wins when
  set. The weekly leaderboard, crowd price weeks, and `priceHistorySince`
  stay global. Apply `20261229120000_local_calendar_day.sql`.
  Lint 0 errors, tsc clean, unit 488, integration 63, Playwright 16.

- [x] **Content moderation for posts, comments, reviews, and profiles** — 2026-12-29, commit aeabc19
  Notes: Diners can report a post, comment, review, or profile. Three
  distinct open reports hide the target. The author still sees it.
  Moderators use `user_roles` and SECURITY DEFINER RPCs. Blocking hides
  that diner's posts and comments. Apply, in order:
  `20261229110000_content_hidden.sql`,
  `20261229111000_content_reports.sql`,
  `20261229112000_moderator_roles.sql`,
  `20261229113000_user_blocks.sql`,
  `20261229114000_hidden_author_visibility.sql`.

- [x] **Pre-save receipt review** — 2026-12-29, commit 0782863
  Notes: After a scan, results is an editable review. The diner can fix
  restaurant, city, date, items, tax, tip, and total before confirm.
  A mismatch between items + tax + tip and the total offers Use computed
  total. `ReceiptParser` defaults to manual entry; an OCR provider can
  plug in later and must keep its key outside the repo. Draft total stays
  0 until confirm, so crowd prices skip uncorrected data. The duplicate
  check runs on the corrected values. `created_at` stays the scan time.
  The reviewed day is `receipts.receipt_date`. Apply
  `20261229104000_receipt_date.sql`. Lint 0 errors, tsc clean, unit 453,
  integration 53, Playwright 15.

- [x] **Warn before saving a duplicate receipt** — 2026-12-29, commit 4082b02
  Notes: Before the final save, the results screen asks
  `find_possible_duplicate_receipts`. A match shows the earlier restaurant,
  total, date, and a link to that receipt, with Save anyway and Cancel.
  A failed check does not block saving. Calendar day is the UTC date of
  `created_at` because receipts have no printed-date column. Native hashes
  the photo with expo-file-system MD5; web uses SHA-256. Old receipts have
  a null hash and match only on restaurant, city, total, and day. Apply
  `20261229103000_duplicate_receipts.sql`.

- [x] **Drop the redundant Node 20 Test workflow and stub navigator in share-image tests** — 2026-12-29, commit d3a4714
  Notes: `.github/workflows/test.yml` (`Test / test`) ran Jest on Node 20, where
  `navigator` is undefined, so `__tests__/lib/shareImage.test.ts` failed on every
  push. `.github/workflows/ci.yml` already runs lint, typecheck, and the same
  unit suite on Node 22. The share-image tests now stub `navigator` when it is
  missing and restore it afterward. `.nvmrc` pins Node 22.

- [x] **Paging and server-side review summaries** — 2026-12-29, commit 40771aa
  Notes: Receipt history, the community feed, restaurant reviews, and
  notifications load a first page and fetch more on scroll. Pages use a
  created_at + id cursor. History sorts keep the newer scan, then id.
  Review count, average, and 1–5 distribution come from
  `get_restaurant_review_summary`. Apply
  `20261229102000_review_summaries.sql`. EXPLAIN used the existing
  receipt, post, review, and notification indexes, so no new index
  was added.

- [x] **Restaurant and city keys, city-paged map spots, and query indexes** — 2026-12-29, commit 8dcbf31
  Notes: `restaurant_key` and `city_key` live in SQL and in `lib/restaurantKeys.ts`.
  Reviews, favorites, map spots, crowd picks, prices, and tags use those keys.
  Receipts keep the typed name. Grouped spots show the most common spelling.
  `list_restaurant_spots` accepts city, limit, and offset. A no-arg call still
  returns every grouped spot. Leaderboard city matching stays exact. Apply, in order:
  `20261229100000_restaurant_city_keys.sql`,
  `20261229101000_query_indexes.sql`.

- [x] **Review follow-ups for notifications, premium, crowd picks, and rate limits** — 2026-12-29, commit 4044ae1
  Notes: Write caps take a per-user, per-kind advisory lock and prune
  `write_events` older than one hour. Screens show the rate-limit
  message. Unread alerts go away when the like, follow, or comment is
  undone; read alerts stay. Opening notifications marks only the rows
  shown. Premium stays locked for every role except `service_role`.
  Crowd picks read distinct scored restaurant names from the database.
  Other diners cannot select bio, dietary preferences, or premium.
  Apply, in order:
  `20261229090000_write_rate_limit_lock.sql`,
  `20261229091000_notification_followups.sql`,
  `20261229092000_lock_premium_roles.sql`,
  `20261229093000_scanned_restaurant_names.sql`,
  `20261229094000_private_profile_columns.sql`.

### MVP (Pre-agent baseline — completed before agent sessions began)
- [x] **User authentication (email/password)** — Supabase Auth via AuthContext
- [x] **Receipt camera capture** — app/(tabs)/scan.tsx
- [x] **Calories-per-dollar calculation** — lib/utils.ts
- [x] **Heat map visualization** — color thresholds in constants/colors.ts
- [x] **Receipt details entry** — app/(tabs)/results.tsx
- [x] **Scan history** — app/(tabs)/index.tsx dashboard
- [x] **User profiles** — app/(tabs)/profile.tsx
- [x] **Leaderboards** — app/(tabs)/leaderboard.tsx
- [x] **Badge system** — user_badges + badges tables, lib/api.ts
- [x] **Dark theme UI** — constants/colors.ts, matte black + teal

- [x] **Fix pre-existing TypeScript errors and broken test runner** — 2026-03-02, commit 0f2654a
  Notes: jest.config.ts had two typos (setupFilesAfterSetup, coverageThresholds),
  scan.tsx used direct supabase import, storage.ts referenced missing FileSystem.EncodingType,
  receipt.test.ts had wrong relative import paths, AuthContext.test.tsx had Jest hoisting issue.

- [x] **Enforce API layer architecture — remove direct supabase imports from screens** — 2026-03-02, commit 19409da
  Notes: All 4 tab screens (index, results, leaderboard, profile) violated the key invariant
  by importing supabase directly. Added fetchRecentReceipts, fetchLeaderboard, fetchUserBadges,
  saveReceipt to lib/api.ts. Added getScoreColor, getScoreLabel utilities to lib/utils.ts.
  Converted home and leaderboard from map()+ScrollView to FlatList. Added error states with
  retry buttons to all screens.

- [x] **Add tests for new API query functions and score utilities** — 2026-03-02, commit ac8c0e5
  Notes: 16 new tests covering fetchRecentReceipts, fetchLeaderboard, fetchUserBadges,
  saveReceipt, getScoreColor, getScoreLabel, threshold constants. Total: 62 tests, 7 suites.

- [x] **Apply missing database migrations** — 2026-03-02, via Supabase MCP
  Notes: Applied server_functions_and_triggers (triggers: updated_at, recalculate_user_stats,
  check_and_award_badges, update_item_medians) and storage_and_delete_policies (receipt-images
  bucket, DELETE/UPDATE policies). Also applied add_city_to_users migration.

- [x] **Profile FlatList + edit profile + share button** — 2026-03-02, commit d6ba792
  Notes: Converted profile badges from ScrollView+map to FlatList (numColumns=3). Added inline
  edit mode for display_name and city. Added updateUserProfile() to api.ts, refreshUser() to
  AuthContext. Wired Share button on results using RN Share.share(). Added city to User type.
  Tests: updateUserProfile, fetchReceipt. Total: 67 tests.

- [x] **Tappable receipt cards + detail view mode** — 2026-03-02, commit 056ce34
  Notes: Dashboard receipt cards now navigate to results with receiptId. Results screen detects
  view mode (receiptId without imageUri) and shows read-only view with pre-computed score.
  Added fetchReceipt() to api.ts. Loading/error/retry states for view mode.

- [x] **Leaderboard city filtering** — 2026-03-02, commit 31189ab
  Notes: Added optional city param to fetchLeaderboard(). "My City" tab appears when user.city
  is set. Uses exact string match on users.city. Test: city-filtered leaderboard.

- [x] **AsyncStorage offline cache fallback** — 2026-03-02, commit 5df88bf
  Notes: fetchRecentReceipts, fetchLeaderboard, fetchUserBadges now cache on success and read
  from cache on failure. Added global AsyncStorage mock for test suite. 5 new cache tests.
  Total: 73 tests, 7 suites.

- [x] **Fix schema gaps for city, leaderboard reads, medians, and badges** — 2026-12-11
  Notes: Migration `20261211120000_fix_schema_gaps.sql`. Adds `users.city` (the app already
  writes it, but the column was never committed). Authenticated users can read profiles
  and posts; anon policies already allowed that and logged-in leaderboard queries did not.
  Item-median upsert matches a column unique index and stores blank city/restaurant as ''.
  Receipt triggers update stats before awarding badges. Rank, streak, and share badges
  are evaluated, including after a post insert. Trigger functions pin `search_path`.
  Adds `delete_own_account()` for the caller's rows. Client export/delete UI is separate.

- [x] **Gallery fallback when camera permission is denied** — 2026-12-11
  Notes: The denied-camera state on scan.tsx now explains that gallery upload still works
  and includes an Upload from Gallery action. A library failure alerts without leaving the
  screen stuck. Test: `__tests__/app/scan.test.tsx`.

- [x] **Fuzzy-match receipt items to the nutrition catalog** — 2026-12-11
  Notes: `getNutritionData` and `estimateCalories` now share a matcher: exact, then
  substring, then `fuzzyMatch` at 0.75 or better for names of 4+ characters. Blank
  names return null so an empty string cannot hit the first catalog row. Nutritionix
  is still not called.

- [x] **Wire leaderboard and badge realtime subscriptions** — 2026-12-11
  Notes: Leaderboard refreshes on user score updates without a loading flash.
  Profile listens for `user_badges` inserts, alerts, refreshes, and unsubscribes
  on unmount. Other tables are still not synced live.

- [x] **Line items, calorie lookup, and typical price on results** — 2026-12-11
  Notes: Results edit mode can add items. Calories fill from `getNutritionData` via
  `sumKnownCalories` until the user types a total. `fetchItemMedian` shows a typical
  price when crowd data exists and does not block the add. Save writes `location_city`
  from the profile, then `addLineItems`. View mode lists saved items. A failed item
  insert still keeps the saved receipt total.

- [x] **Broader realtime sync** — 2026-12-12, commit ae08c08
  Notes: Home refreshes the signed-in user's receipts and the community posts
  without a loading flash, and refreshes profile stats when a receipt changes.
  Profile listens to that user's row and skips the refresh while a name edit
  is open. An open receipt reloads itself and its line items. Leaderboard and
  badge channels are unchanged. Apply
  `20261212040000_realtime_publication.sql` or those events never arrive.
  The users table is filtered on `id`, not `user_id`.

- [x] **Crowdsourced restaurant reviews** — 2026-12-12, commit 64d6662
  Notes: `restaurant_reviews` stores one 1–5 star review per user per
  normalized restaurant name. City is display-only because `users.city` is
  free text. `display_name` is copied at post time. Results shows the latest
  20 reviews and an average of up to 500 ratings, in edit mode once the
  restaurant is named and on a saved receipt. Apply
  `20261212020000_restaurant_reviews.sql` before reviews can be saved.
  Deleting a user cascades their reviews.

- [x] **Item tag voting** — 2026-12-12, commit b7e2b90
  Notes: Saved receipts show suggested labels plus any crowd tally for that
  dish. One vote per user per tag. A trigger rewrites `item_tags` counters and
  a public `item_tag_tallies` row. Adding a new tag also casts an up vote.
  Tapping the same direction again clears it. Apply
  `20261212030000_item_tag_votes.sql` before votes will save. Tags are edited
  on the saved receipt, where line items already have ids.

- [x] **Predictive price analysis** — 2026-12-12, commit 73b07ff
  Notes: `item_price_history` stores a weekly average per item, restaurant, and
  city. A security-definer trigger on `line_items` insert maintains it, and the
  migration backfills from existing receipts. Results shows the outlook once the
  restaurant name is known, in edit mode and on the saved receipt. A move under
  5% is "holding steady". The next week continues the last week-to-week slope.
  One week of data falls back to the `item_medians` average and does not invent
  a direction. The typical-price hint on add-item is unchanged. Apply
  `20261212010000_item_price_history.sql` before trends will load.

- [x] **Post scores and export or delete account data** — 2026-12-11
  Notes: Share writes a `posts` row (so share badges can count) and still opens the
  phone share sheet if the insert fails. Home shows the latest community captions.
  Profile exports the user's rows as JSON and calls `delete_own_account`. That
  database function is in the schema-gaps migration and must be applied before
  deletion succeeds. An image card for Instagram/TikTok needs a capture package
  that is not approved.

- [x] **MVP test loop: CI plus a sample web session** — 2026-12-11
  Notes: `.github/workflows/ci.yml` is the CI workflow. The earlier
  `.github/workflows/test.yml` job ran `tsc` and Jest on Node 20 and was
  removed because it duplicated the unit job and failed on `navigator`.
  `npm run dev:web:demo` sets `EXPO_PUBLIC_DEMO=1` and
  serves Expo web with labeled sample receipts, posts, badges, and a leaderboard.
  Any email and password signs into that sample account. The flag is off during Jest,
  so tests still hit the Supabase mocks. Live Supabase is unchanged: apply
  `20261211120000_fix_schema_gaps.sql` on the project before delete-account or
  cross-user reads will succeed there.

- [x] **Unit, integration, and end-to-end test environment** — 2026-12-12, commit 341680d
  Notes: Jest coverage gates, local Supabase integration (RLS, triggers,
  delete_own_account, seed data), and Playwright against the Expo web build
  including profile export and account deletion. See TESTING.md.

- [x] **Nearby restaurant map** — 2026-12-12, commit 38ff9e9
  Notes: A Map tab lists the best calories-per-dollar score for each
  restaurant and city. Pins use `receipts.location_lat` and
  `location_lng`, which were already nullable, so this migration does not
  add columns and does not call a geocoding API. Missing coordinates stay
  off the map and remain in the list. Web renders the list only because
  react-native-maps has no web build. The read path is
  `list_restaurant_spots()`, which does not expose photos, OCR text, or
  user ids. Apply `20261212210000_restaurant_spots.sql`. Seeded Taco Stand
  and Salad Bar now have coordinates. Expo Go includes react-native-maps.
  A standalone Android build would need a Google Maps key in app config;
  this repo does not add one. Expo Go supplies its own.
- [x] **Instagram/TikTok share card** — 2026-12-12, commit b6f3402
  Notes: Profile renders a branded card of the user's top three
  calories-per-dollar meals and captures it with react-native-view-shot.
  Native shares the PNG through expo-sharing. Web uses the Web Share API
  when the browser can attach a file, and otherwise downloads
  `bite-back-card.png`. Both packages are in the Expo Go SDK bundle.
  No migration and no API key.
- [x] **Receipt photo upload** — 2026-12-12, commit 9d4046f
  Notes: Captured photos are stored in the private
  `receipt-images` bucket at `{userId}/{receiptId}/original.{ext}`.
  `receipts.image_url` keeps that key so a later OCR step can download it.
  The results screen shows the local preview, then a signed URL on the saved
  receipt. The app deletes that object through the Storage API before the
  receipt row or the account is deleted. Supabase rejects a SQL delete of
  storage.objects, and that delete would leave the file bytes behind. Apply
  `20261212200000_private_receipt_images.sql` on the hosted project. The
  bucket row is in that migration; no separate dashboard bucket is required.
  `expo-file-system` reads the captured photo. The camera and gallery
  picker already save at quality 0.8.

- [x] **API rate limiting** — 2026-12-18, commit b1c54d1
  Notes: A signed-in diner can post 10 times, comment 30 times, like 60
  times, and follow 30 times in an hour. Deleting a row does not reset
  the count. The next write is rejected. Another diner is unaffected.
  The service role is not capped. Apply
  `20261218110000_write_rate_limits.sql` on the hosted project.

- [x] **Crowd recommendations** — 2026-12-18, commit fd176de
  Notes: Home opens crowd picks. The list is restaurants in the diner's
  city, best calories per dollar first, skipping places they already
  scanned. The same restaurant at two coordinates is one pick. Free plan
  shows 3. Premium shows 10. The screen says this is crowd data, not a
  trained model. No migration and no new packages.

- [x] **Premium gating** — 2026-12-18, commit 11634ba
  Notes: Profile shows Free plan or Premium from `users.is_premium`.
  A signed-in diner cannot set that flag. The service role can. Free
  picks are capped at 3 and premium picks at 10. Checkout is blocked
  because no payment package is approved. Apply
  `20261218100000_lock_premium.sql` on the hosted project.

- [x] **Notifications** — 2026-12-18, commit f2cb49c
  Notes: A like, a comment, or a follow writes an in-app alert for the
  other diner. Your own like does not. Home shows the unread count.
  Opening the list marks them read. A second like or follow from the
  same diner does not write another alert. Apply
  `20261218090000_notifications.sql` on the hosted project.
  No new packages.

- [x] **Diner page** — 2026-12-18, commit 2c3201f
  Notes: Tapping an author or a leaderboard name opens a public card:
  display name, city, best score, scan count, follow counts, and that
  diner's shared posts. Diet, bio, and premium are not loaded. A diner
  can follow from the page. No migration and no new packages.

- [x] **Own posts** — 2026-12-17, commit 8ce319b
  Notes: The author can delete a community post after a confirmation.
  Someone else cannot. Pulling the home list reloads scans, the feed,
  likes, and follows. No migration and no new packages.

- [x] **Follow diners** — 2026-12-17, commit b33beeb
  Notes: A post by someone else has Follow. Home can show Everyone
  or Following. A diner cannot follow themselves. Signed-in diners
  can read the follow list. They can change only their own follows.
  Account export includes them. Apply
  `20261218080000_user_follows.sql` on the hosted project.
  No new packages.

- [x] **Comments on community posts** — 2026-12-17, commit 0f7b7aa
  Notes: Home shows the author's name and a comment thread. A comment
  is trimmed and capped at 280 characters. The display name is copied
  from the profile, so a client-supplied name is ignored. The database
  recounts `comments_count` and ignores a client-supplied count.
  A diner can read every comment and delete only their own. Account
  export includes them. Apply `20261218070000_post_comments.sql` on
  the hosted project. No new packages.

- [x] **Dietary preferences** — 2026-12-17, commit 3b4e88f
  Notes: Profile edit saves vegan, vegetarian, keto, and a comma
  separated allergy list on the existing `users.dietary_preferences`
  column. Allergies are trimmed, unique, at most 12, and each name is
  at most 24 characters. The profile shows "Vegetarian · No peanuts".
  The leaderboard still omits this field. No migration and no new packages.

- [x] **Favorite restaurants** — 2026-12-17, commit fefa71f
  Notes: A restaurant page can be saved. The profile lists those
  restaurants and opens the page again. The key is the trimmed,
  lowercased name, so "Taco  Bell" and "taco bell" are one row.
  A blank name is rejected. A diner can read only their own rows.
  Account export includes them. Apply
  `20261218060000_restaurant_favorites.sql` on the hosted project.
  No new packages.

- [x] **Current streak** — 2026-12-17, commit f4501fb
  Notes: Profile shows consecutive UTC days with a scored receipt,
  ending today or yesterday. A missed day ends it. Drafts are skipped.
  The cache key is `cache:streak`. The sample session uses the same
  rule. No migration and no new packages.

- [x] **Sort scan history** — 2026-12-17, commit c00592d
  Notes: All scans can order by newest, best deal, or highest spend.
  Best deal is calories per dollar. Highest spend is the receipt total.
  A tie keeps the newer scan. Drafts with a zero score or total fall
  to the end of those two sorts. The cache key includes the sort.
  No migration and no new packages.

- [x] **Like a community post** — 2026-12-17, commit d0bd47d
  Notes: Home shows Like on each community post and the current count.
  One row per diner in `post_likes`. A second like is rejected. A
  client-supplied `likes_count` is reset to 0 on insert, and diners
  cannot update that column. The trigger recounts after insert and
  delete. A diner can read only their own likes. Account export
  includes them. Apply `20261218050000_post_likes.sql` on the hosted
  project. No new packages.

- [x] **Compare two meals** — 2026-12-17, commit 8089a11
  Notes: All scans links to `/compare`. The diner picks two scored meals.
  Drafts stay off the list. The higher calories per dollar is the better
  deal, and a matching score is a tie. A third pick replaces the older
  one. No migration and no new packages.

- [x] **Password reset** — 2026-12-17, commit 26e5468
  Notes: Login links to `/reset`. `requestPasswordReset` sends the
  email through Supabase and redirects to the current site origin, which
  is already on the local allow list. The confirmation does not say
  whether the account exists. A recovery link's hash is turned into a
  session and `needsPasswordReset` holds the diner on `/new-password`
  until `updatePassword` succeeds. The sample session skips the email.
  No migration and no new packages.

- [x] **Community scores** — 2026-12-17, commit 6fd5537
  Notes: Home shows the shared calories per dollar on a community post,
  colored with the same thresholds as a receipt. The score is snapshotted
  from the author's receipt when the post is inserted. A client-supplied
  value is ignored. A draft or another diner's receipt leaves it empty.
  The sample post for Sample Burger shows 180. Apply
  `20261218040000_post_scores.sql` on the hosted project. No new packages.

- [x] **Restaurant page** — 2026-12-17, commit 9beb368
  Notes: `/restaurant` is a hidden tab. It shows the best calories per
  dollar and the scored-scan count for that restaurant, the signed-in
  diner's matching receipts, reviews, and the restaurant price trend.
  The map and a saved receipt both open it. Visits are the first 20
  name matches with a total above zero. The sample session builds spots
  from its receipts and shows empty reviews and prices. No migration
  and no new packages.

- [x] **Week in review** — 2026-12-17, commit b78ce10
  Notes: Profile shows spend, calories per dollar, and the best meal
  for receipts with total > 0 created in the last 7 days. Spend is the
  sum of totals. Calories per dollar is total calories divided by that
  spend. A tie keeps the newer meal. Drafts are skipped. The cache key
  is `cache:week-review`. The sample session uses the same window. No
  migration and no new packages.

- [x] **Searchable scan history** — 2026-12-17, commit 068f404
  Notes: Home still lists the latest five scans. All scans opens
  `app/(tabs)/history.tsx`, hidden from the tab bar. Search matches the
  restaurant name, 20 at a time, and ignores `%`, `_`, and `\`. Unfinished
  scans can be discarded from that list. The cache key is
  `cache:receipt-history`. The sample session uses the same search. No
  migration and no new packages.

- [x] **API modules behind one entry point** — 2026-12-17, commit e14df77
  Notes: `lib/api.ts` re-exports the same functions and types. Receipts,
  spots, the leaderboard, badges, reviews, tags, prices, posts, account,
  and the calorie catalog each live in `lib/api/`. Offline cache reads
  and writes share `lib/api/cache.ts` and keep the same keys. Screens
  import realtime subscriptions from `@/lib/api`. Draft creation and
  line-item insert stay in `lib/services/receipt.ts` and are reached
  through a lazy `require` so other calls do not load `expo-file-system`.
  `finalizeReceipt` is gone. Saving a receipt still omits `location_city`
  when the caller does not pass a city. No migration and no new packages.

- [x] **Leaderboard ranks at read time** — 2026-12-17, commit 9125a9a
  Notes: A receipt change updates that diner's scan count and best score
  only. `refresh_leaderboard_ranks` no longer rewrites every rank.
  `list_leaderboard` returns rank, display name, city, score, and scan
  count for one page. It does not return bio, dietary preferences, or
  premium status. Weekly rank uses scored receipts from the last 7 days.
  The screen still shows the top 50, and a users change still refreshes
  the board, with the published row limited to `id`. Rank badges use the
  same all-time order for the diner on that receipt. Apply
  `20261218030000_leaderboard_read_ranks.sql` on the hosted project.
  The sample session uses the same filters. No new packages.

- [x] **Saved receipt edits** — 2026-12-17, commit 0bf2b09
  Notes: A saved receipt opens read-only. Edit changes the restaurant,
  subtotal, total, calories, and line items. Delete confirms, then
  `deleteOwnReceipt` removes the private photo and the row. Line items
  are replaced in one transaction (`replace_receipt_line_items`). If that
  call fails, the form stays up so the same list can be saved again.
  Crowd medians and weekly prices rebuild from scored receipts. Badges
  are revoked when the user no longer qualifies, and a user with no
  scored receipts has a null leaderboard rank. Apply
  `20261218020000_receipt_edits_refresh_crowd.sql` on the hosted project.
  The sample session uses the same replace and delete path. No new packages.

- [x] **Unfinished draft lifecycle** — 2026-12-17, commit 037a44b
  Notes: An abandoned scan is a receipt whose total is not greater than 0,
  the same rule stats already use. Home labels it unfinished. Opening it
  returns the edit form with the stored photo, so it can be saved.
  Discard calls `deleteOwnReceipt`, which removes the private photo and
  then the row. Share and reviews stay on saved receipts. Line items on
  a draft do not move item medians or weekly price history
  (`20261218010000_drafts_skip_crowd_aggregates.sql`). The sample
  session uses the same rule. No new packages.

- [x] **Receipt spinner and coalesced realtime reloads** — 2026-12-17, commit 7a5e053
  Notes: The hypothesis was right. `loadReceipt` gives every fetch a
  generation, and the first load's `finally` cleared the spinner only
  when that generation was still current and the fetch was not silent.
  A live update during the first load starts a silent fetch, bumps the
  generation, and neither `finally` clears the spinner. The newest load
  now clears it. Home, the leaderboard, and the open receipt still
  refetch on the first realtime event. Further events while that refetch
  is in flight become one trailing refetch (`lib/coalesce.ts`). No new
  packages and no migration.

- [x] **Idempotent scan counts, web alerts, and function search_path** — 2026-12-12, commit 9b2374d
  Notes: `saveReceipt` no longer writes `total_scans`. `recalculate_user_stats`
  recounts receipts with `total > 0` and takes a per-user advisory lock first,
  so a re-save does not add a scan and a new scored receipt adds one.
  `lib/alert.ts` uses `window.alert` / `window.confirm` on web and `Alert.alert`
  on native, including delete-account and sign-out. Migration
  `20261212193000_pin_function_search_path.sql` sets
  `search_path = public, pg_temp` on every non-extension function in `public`.

---

## Blockers

Agent documents anything that stopped progress here.

Vision scan and USDA lookup no longer need those unapproved packages. The owner still has to set Edge Function secrets and deploy the functions.

<!--
Format:
**BLOCKER: [Short title]**
- Attempted: [what was tried]
- Error: [exact error or description]
- Needs from developer: [specific action or info required]
- Workaround tried: [if any]
-->

---

## Agent Notes

Agent writes observations the developer should see after each session.
Supabase RLS surprises, performance concerns, type system gaps,
anything worth flagging.

[2026-03-02] — **Architecture violation was widespread.** Every tab screen imported
`lib/supabase.ts` directly, violating the #1 key invariant. This has been fixed — all
screens now go through `lib/api.ts`. The `lib/api.ts` file previously only had nutrition
mock data; it now serves as the proper data gateway per ARCHITECTURE.md.

[2026-03-02] — **Test infrastructure was entirely broken.** Two typos in jest.config.ts
(`setupFilesAfterSetup` and `coverageThresholds`) meant no tests could run at all. The
AuthContext test also had a Jest hoisting issue that prevented mock setup. All fixed.

[2026-03-02] — **Missing utility functions.** CONVENTIONS.md references `getScoreColor` and
score threshold constants (`SCORE_EXCELLENT`, `SCORE_FAIR_MIN`) but they didn't exist in
`lib/utils.ts`. Added them along with `getScoreLabel`.

[2026-03-02] — **No sprint goals set.** GOALS.md had empty P0/P1/P2 templates. Developer
should populate specific goals before next session for maximum productivity.

[2026-03-02] — **Database triggers now live.** Server-side triggers for recalculate_user_stats,
check_and_award_badges, update_item_medians, and updated_at are active. The client-side user
stats update in saveReceipt() is now redundant (server trigger handles it), but kept for
defense-in-depth. Developer may remove the client-side update in a future cleanup.

[2026-03-02] — **Security advisors flagged mutable search_path on all trigger functions.** All
5 functions (update_updated_at, recalculate_user_stats, check_and_award_badges,
refresh_leaderboard_ranks, update_item_medians) have WARN-level search_path issues. Non-blocking
for MVP but should be addressed before production. See:
https://supabase.com/docs/guides/database/database-linter?lint=0011_function_search_path_mutable

[2026-03-02] — **73 tests across 7 suites.** Up from 62 at session start. New tests cover
updateUserProfile, fetchReceipt, city-filtered leaderboard, and 5 AsyncStorage cache fallback
scenarios.

[2026-12-11] — **Documented project path does not exist here.** CLAUDE.md and
WORKFLOW.md require `/home/agentuser/projects/BiteBack/`. This checkout is the Bite Back
repo at the workspace root. No files were moved.

[2026-12-11] — **Search path warning from 2026-03-02 is addressed in the new migration**
by setting `search_path = public` on the trigger functions and `delete_own_account()`.

[2026-12-11] — **Nutrition lookup stays on the local catalog.** Fuzzy matching closes the
misspelling gap. Nutritionix is listed as not-yet-approved and there is no API key, so
the scan flow still must not block on a remote lookup.

[2026-12-11] — **Line-item calories do not block the receipt.** A missing catalog match
leaves calories unknown and the total field editable. A failed `item_medians` read only
drops the typical-price hint. OCR and Nutritionix remain unapproved.

[2026-12-11] — **Account deletion depends on the schema migration being applied.** The
profile calls `supabase.rpc('delete_own_account')`. The function is merged in the repo.
Until it is applied on the Supabase project, the button fails closed and shows an error.
The same migration's SELECT policy is what lets signed-in users read other people's posts.

[2026-12-11] — **Still open after this pass:** item tag voting, premium gating, ML
recommendations, backend rate limits, OCR, Nutritionix, maps, and a rendered share card.

[2026-12-11] — **Click-through feedback does not need Supabase credentials.**
`npm run dev:web:demo` (or `EXPO_PUBLIC_DEMO=1` with `npm run dev:web`) opens the
sample session. Do not turn demo on just because the Supabase URL is empty — that
would make Jest skip the mocked client. GitHub Actions now typechecks and tests
every pull request once this workflow is on main. On web, the in-app back arrow
on a receipt returns home. The browser Back button can throw in the tab router
(`reading 'stale'`); that is the hidden results tab, not the sample data.

[2026-12-12] — **Test stack.** Unit tests mock Supabase. Integration tests hit
the local CLI stack. Playwright drives the Expo web build because there is no
android/ or ios/ project. Studio, analytics, edge functions, realtime, and
inbucket stay off in the local config. Realtime helpers stay unit-tested.

[2026-12-12] — **Fixes this test pass still needed after main.** Web Alert.alert
does not navigate after a save, sign-out, or account deletion. PostgREST numeric
strings crashed toFixed. Home did not refetch after returning from a save.
Auth isLoading unmounted the navigator and crashed Expo Router on web sign-out.
Signup could race the auth listener on the profile insert. Schema, gallery,
fuzzy match, realtime, line items, and the export/delete UI were already on main.

[2026-12-12] — **Still open.** saveReceipt increments total_scans on every save
of the same receipt and overwrites the trigger. Validation Alert.alert calls
are still silent on web.

[2026-12-12] — **Scan count, web alerts, and search_path.** `saveReceipt` no
longer overwrites the trigger. `recalculate_user_stats` locks the user, then
sets `total_scans` from the count of scored receipts. Saving the same receipt
again leaves the count unchanged. A second scored receipt adds one. Alerts go
through `lib/alert.ts`: `window.alert` for a notice and `window.confirm` when
there is a cancel button (delete account, sign out). The OK callback still
runs after a web alert, so a saved receipt navigates home. Migration
`20261212193000_pin_function_search_path.sql` sets
`search_path = public, pg_temp` on public functions, including the security
definer ones. `search_path = public` alone still searched `pg_temp` first.

[2026-12-12] — **Realtime publication does not stream receipt contents to anon.**
`20261212040000_realtime_publication.sql` adds `users`, `user_badges`, and
`posts` in full. Receipts publish only `id, user_id`. Line items publish only
`id, receipt_id`. OCR text, image paths, and coordinates are not in the
publication. The old anon policies "Public can read receipts for leaderboards"
and "Public can read line items" are dropped. The leaderboard reads `users`.
The community feed reads `posts`. Signed-in owners still read their own rows. Receipts and line items keep
their primary-key replica identity so saves and account deletion still work.
A full replica identity would require every column in the publication list.
A silent reload that fails leaves the open receipt's items on screen, and a
slower response cannot overwrite a newer receipt. Profile still skips a live
update while Edit Profile is open.

[2026-12-12] — **Reviews need the new migration.** `restaurant_reviews` is
absent until `20261212020000_restaurant_reviews.sql` is applied. The average
on screen is the latest 500 ratings, not a lifetime aggregate, and the list
is the latest 20. "Taco Bell" and "taco  bell" share one page because the
key lowercases and collapses spaces. The author name is copied from
`users.display_name` in a BEFORE trigger, so the client cannot choose it.
A `receipt_id` must belong to the signed-in user. The offline cache key
includes the user id. A renamed profile does not rewrite older reviews
until that review is saved again. Account deletion cascades these rows.

[2026-12-12] — **Item tag votes need the new migration.**
`20261212030000_item_tag_votes.sql` adds `item_tag_votes` and `item_tag_tallies`.
A diner has one vote per dish, restaurant, and tag, even if the receipt has
that dish on two lines. The tally counts distinct diners. The trigger locks
the tally row before it recounts, so two votes at once cannot leave a stale
sum. Until the migration is applied, saving a vote fails. Suggestions are
spicy, fresh, fried, greasy, sweet, vegetarian, gluten-free, large portion,
and small portion. Custom tags are 1–24 characters.

[2026-12-12] — **Price trends need the new migration.** `item_price_history` is
not in the live database until `20261212010000_item_price_history.sql` is
applied. Until then the results screen shows "Could not load price trends" and
the receipt itself still saves. History is public weekly averages, not raw
receipts. A week with a single scan still exposes that one price. Restaurant
names match the trimmed receipt text, same as `fetchItemMedian`, so "Taco Bell"
and "taco bell" stay separate rows. The outlook keeps the newest 1,000
item-weeks in the last 26 weeks. A slope is drawn only when those last two
populated weeks are exactly seven days apart. Medians are capped at 200.

[2026-12-12] — **Nearby map.** `list_restaurant_spots()` is the read path.
Receipt coordinates were already nullable, so the migration adds no columns
and no geocoding key. Web shows the list. Apply
`20261212210000_restaurant_spots.sql` before the Map tab can load. Expo Go
includes react-native-maps. A standalone Android build still needs a Google
Maps key, which is not committed.

[2026-12-12] — **Share card.** Profile captures the top three scored meals.
react-native-view-shot 4.0.3 and expo-sharing are in the Expo Go bundle for
SDK 54, so this does not need a custom dev client. Web downloads the PNG
when `navigator.canShare({ files })` is false. No migration.

[2026-12-12] — **Receipt photos are private object keys.** Apply
`20261212200000_private_receipt_images.sql` before uploads succeed on a
hosted project. `receipts.image_url` is `{userId}/{receiptId}/original.{ext}`,
not a public URL. The results screen signs that key for an hour. A local
file URI is no longer written onto the draft. The app deletes the object
through the Storage API before the receipt or account row goes away.
Supabase rejects a SQL delete of storage.objects. Image paths stay out of
the realtime publication. OCR is still not installed.

[2026-12-18] — **A diner has a public page.** The feed and the
leaderboard open it. It shows name, city, score, follows, and shared
posts. Diet stays off the card. No migration. Next: notifications.

[2026-12-17] — **A diner can delete their own post.** Home also
reloads when the list is pulled. No migration. Next social gaps are
still open: a public diner page and notifications. OCR and Nutritionix
stay blocked.

[2026-12-17] — **Diners can follow each other.** Home filters the feed
to people you follow. Apply `20261218080000_user_follows.sql`. Next:
delete your own post and pull to refresh. OCR and Nutritionix stay
blocked.

[2026-12-17] — **Community posts have comments.** Home shows the author
and a short thread. The database owns the count and the display name.
Apply `20261218070000_post_comments.sql`. Next: follow diners, then
delete your own post and pull to refresh. OCR and Nutritionix stay
blocked.

[2026-12-17] — **Dietary preferences can be edited.** The profile saves
vegan, vegetarian, keto, and allergies on the column that already
existed. No migration. The competitive list inside approved packages
is done. OCR and Nutritionix stay blocked.

[2026-12-17] — **Restaurants can be saved.** The restaurant page saves
one normalized name per diner. The profile opens that page again.
Apply `20261218060000_restaurant_favorites.sql`.

[2026-12-17] — **The profile shows the current streak.** Consecutive
UTC days with a scored receipt, ending today or yesterday. No migration.

[2026-12-17] — **Scan history can be sorted.** Newest, best deal, or
highest spend. A tie keeps the newer scan. No migration.

[2026-12-17] — **Community posts can be liked.** Home toggles one like
per diner and shows the count from `posts.likes_count`. The database
owns that count. Apply `20261218050000_post_likes.sql` on the hosted
project. Next: sort scan history, the current streak, favorite
restaurants, then dietary preferences. OCR and Nutritionix stay blocked.

[2026-12-17] — **Community posts show the shared score.** Home colors
the snapshotted calories per dollar. Receipts stay private. Apply
`20261218040000_post_scores.sql` on the hosted project.

[2026-12-17] — **Two meals can be compared.** All scans opens `/compare`.
The diner picks two scored meals and sees calories per dollar side by
side. The higher score is the better deal. Drafts stay off the list.
No migration.

[2026-12-17] — **Password reset.** Login can request a reset email.
The recovery link signs the diner in and keeps them on the new-password
screen until the new password is saved. Auth stays in `AuthContext`.
No migration.

[2026-12-17] — **A restaurant has its own page.** The map and a saved
receipt open `/restaurant`. It shows the crowd score, the diner's
scored visits, reviews, and the price trend that used to live only on
one receipt. No migration.

[2026-12-17] — **The profile shows this week.** Scored receipts from
the last 7 days, the same window as the weekly leaderboard. Spend is
the sum of totals. Calories per dollar is total calories divided by
that spend. The best meal is the highest score, and a tie keeps the
newer receipt. Drafts stay out. The sample session uses the same
window. No migration. Next: a restaurant page, password reset,
community scores on posts, then comparing two meals.

[2026-12-17] — **Scan history is searchable.** Home still shows five
scans. All scans pages the diner's receipts and matches the restaurant
name. A stale response cannot replace a newer page. The sample session
uses the same search. No migration. Next in the competitive series:
week in review, a restaurant page, password reset, community scores
on posts, then comparing two meals. OCR and Nutritionix stay blocked
on unapproved packages.

[2026-12-17] — **Queries live in feature modules behind `lib/api.ts`.**
Screens still import `@/lib/api`. Home, profile, the leaderboard, and
results also import their realtime subscriptions from that file.
`lib/services/realtime.ts` remains the channel implementation.
`createDraftReceipt`, `addLineItems`, `deleteReceipt`,
`getReceiptWithItems`, and `getUserReceipts` are reachable from the
barrel and still implemented in `lib/services/receipt.ts`, loaded with
`require` on first use. `finalizeReceipt` duplicated `saveReceipt` and
had no screen caller. It always wrote `location_city`, including null.
`saveReceipt` writes that column only when a city is provided, which
leaves a stored city in place, so the duplicate was removed. Cache keys
and fallback behavior are unchanged. No migration.

[2026-12-17] — **Leaderboard ranks are computed when the board is read.**
`recalculate_user_stats` updates the diner whose receipt changed and
clears `leaderboard_rank`. `list_leaderboard` ranks that filtered board
before applying limit and offset. Weekly rank is the max calories per
dollar of receipts with total > 0 created in the last 7 days. The
realtime publication for `users` lists only `id`, so a live refresh
does not ship the rest of the profile. Apply
`20261218030000_leaderboard_read_ranks.sql` on the hosted project.
The owner's own profile read is unchanged, and the existing public
profile policies still allow a direct select of `users`.

[2026-12-17] — **Saved receipt edits.** The owner can edit a saved receipt's
restaurant, subtotal, total, calories, and line items from the results
screen, and can delete it after a confirmation. Delete uses the same
photo-then-row path as draft discard. Item medians and weekly price
history were insert-only, so edits and deletes left stale samples.
`20261218020000_receipt_edits_refresh_crowd.sql` rebuilds the affected
crowd row from line items on receipts with total > 0, revokes badges
that no longer qualify, and clears `leaderboard_rank` when the scan
count drops to zero. `replace_receipt_line_items` writes the item list
in one transaction. A failed item save stays on the form. Apply that
migration on the hosted project. No new packages.

[2026-12-17] — **Unfinished drafts.** A draft is any receipt with a total
that is not greater than 0. There is no status column. Home shows those
rows as unfinished, and opening one leaves view mode for the edit form.
Leaving the scan screen still keeps the draft. Discard deletes the
photo through the Storage API before the row. Crowd price triggers skip
line items while the parent total is not greater than 0. Apply
`20261218010000_drafts_skip_crowd_aggregates.sql` on the hosted project.

[2026-12-17] — **Receipt loading spinner.** A silent reload during the
first `loadReceipt` is the current generation, so the visible load's
`finally` no longer matches and the silent load used to refuse to clear
`isLoadingReceipt`. The receipt stayed on the spinner. The newest load
clears it, including that silent reload. A burst of realtime events on
home, the leaderboard, and the open receipt starts one refetch and, if
more events arrived while it was in flight, one trailing refetch. A
single event still refetches immediately. Profile badge alerts are
unchanged.

[2026-12-29] — **Q26 review follow-up.** Deskew rotated readable receipts and
made the Whataburger read worse, so it is disabled. Faded-photo quality is
judged before contrast stretch. Cached `scan-receipt` results previously
skipped item filtering; they now drop lane, cash, and deposit lines. The
fresh pipeline already ran `validateVisionReceipt`. `LANE Ave` is dropped
offline; a coke line named `SM COKE, EASY ICE` was also being treated as a
modifier because the modifier pattern matched `easy ice` anywhere.

[2026-12-29] — **Legacy Test workflow.** `Test / test` failed on Node 20
because `shareImage.test.ts` called `Object.defineProperty(navigator, ...)`.
CI on Node 22 already covers lint, typecheck, unit, integration, and e2e,
so the Node 20 workflow was removed. The share-image tests now run on
Node 20 and Node 22.

[2026-12-29] — **Production resilience.** Apply
`20261229121000_app_errors.sql` before crash reports will save. The
offline banner uses fetch outcomes because NetInfo is not approved.
Demo mode still skips Supabase writes, including error logs.

[2026-12-29] — **Content moderation.** Reports, auto-hide, moderator
RPCs, and blocking are in. Apply the four migrations after
`20261229104000_receipt_date.sql`. Assign a moderator with the SQL in
ARCHITECTURE.md. Do not commit a real user id.
