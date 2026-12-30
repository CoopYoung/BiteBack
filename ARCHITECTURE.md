# ARCHITECTURE.md — Bite Back Architecture Reference
# Developer maintains this. Agent reads before modifying anything.
# If this file and the actual code disagree, the code is truth —
# update this file to match reality.

---

## Project Overview

**App name:** BiteBack
**Tagline:** "More bread for your bread"
**Purpose:** Crowdsourced calories-per-dollar scoring for restaurant
meals. Users scan receipts, get a value score, compete on leaderboards,
and earn badges for finding deals.
**Status:** Active development — MVP features complete, enhancements in progress
**Primary user:** Budget-conscious restaurant diners who want maximum
nutritional value per dollar spent

**Platform:** React Native with Expo (managed workflow)
**Language:** TypeScript (strict mode)
**Node version:** 22 (see .nvmrc)
**Package manager:** npm
**Project directory:** `/home/agentuser/projects/BiteBack/`
**Native IDs:** `app.json` keeps the placeholder `com.example.biteback`.
`app.config.ts` can override the iOS bundle id, Android package, and EAS
project id from env. See RELEASING.md.

---

## Repository Structure

```
BiteBack/
├── CLAUDE.md                    ← Agent directive (never modify)
├── GOALS.md                     ← Task list (agent updates)
├── ARCHITECTURE.md              ← This file (developer maintains)
├── CONVENTIONS.md               ← Code style (developer maintains)
├── WORKFLOW.md                  ← Session workflow (never modify)
│
├── app/                         ← Expo Router file-based navigation
│   ├── _layout.tsx              ← Root layout — auth gate lives here
│   ├── +not-found.tsx           ← 404 screen
│   ├── (auth)/                  ← Unauthenticated route group
│   │   ├── _layout.tsx          ← Auth stack layout
│   │   ├── index.tsx            ← Login screen
│   │   ├── signup.tsx           ← Registration screen
│   │   ├── reset.tsx            ← Request a password reset email
│   │   └── new-password.tsx     ← Choose a new password from the email link
│   └── (tabs)/                  ← Authenticated route group
│       ├── _layout.tsx          ← Tab bar configuration
│       ├── index.tsx            ← Home dashboard
│       ├── scan.tsx             ← Receipt camera / capture
│       ├── leaderboard.tsx      ← Global, country, and city diner and restaurant rankings
│       ├── profile.tsx          ← User profile, badges, and this week's meals
│       ├── results.tsx          ← Receipt details + score
│       ├── history.tsx          ← Searchable scan history, sorted by newest, best deal, or spend
│       ├── restaurant.tsx       ← Crowd score, visits, reviews, and price trend
│       ├── dish.tsx             ← Dish price, score, ratings, tags, nearby value, and save
│       ├── compare.tsx          ← Meals or two or three restaurants, side by side, hidden from the tab bar
│       ├── diner.tsx            ← Public diner card and their shared scores
│       ├── notifications.tsx    ← Likes, comments, follows, grouped alerts, and hidden-content notices
│       ├── notification-settings.tsx ← Category toggles for in-app alerts
│       ├── picks.tsx            ← Crowd picks from city scores
│       ├── discover.tsx         ← City Go now, hidden gems, slipping, and Avoid
│       ├── moderation.tsx       ← Moderator review queue, hidden from the tab bar
│       ├── moderation-appeals.tsx ← Moderator appeals queue, hidden from the tab bar
│       ├── moderation-log.tsx   ← Moderator action log, hidden from the tab bar
│       ├── moderation-health.tsx ← Moderator and admin app health, hidden from the tab bar
│       ├── appeal.tsx           ← Author appeal for a hidden item, hidden from the tab bar
│       ├── insights.tsx         ← Monthly budget, pace, and value insights, hidden from the tab bar
│       ├── about.tsx            ← Version, build, and git commit
│       ├── privacy.tsx          ← Draft privacy policy
│       ├── terms.tsx            ← Draft terms of use
│       ├── licenses.tsx         ← Open-source licenses
│       └── paywall.tsx          ← Premium checkout, restore, and manage subscription
│
├── components/                  ← Shared reusable UI components
│   ├── Button.tsx
│   ├── ErrorBoundary.tsx        ← Root and per-screen crash fallback
│   ├── ErrorFallback.tsx
│   ├── HiddenBadge.tsx
│   ├── OfflineBanner.tsx        ← Shown after consecutive network failures
│   ├── ReportSheet.tsx
│   ├── MealRatingCard.tsx
│   ├── RatingChips.tsx
│   ├── BitterScaleBadge.tsx     ← Score badge and component breakdown
│   ├── BitterScaleDial.tsx      ← Signature score ring
│   ├── ScoreInfoSheet.tsx       ← Short explanation of the 0–100 score
│   ├── GlassSurface.tsx         ← Frosted glass with web fallback
│   ├── GlassTabBar.tsx          ← Glass tab bar with a sliding active mark
│   ├── ToastHost.tsx            ← Stacked frosted toasts above the tab bar
│   ├── SkeletonCrossfade.tsx    ← Cross-fade from a skeleton to loaded content
│   ├── RowMotion.tsx            ← Exit motion for a dismissed or deleted row
│   ├── DishSkeleton.tsx         ← Dish-page loading placeholder
│   ├── PressableScale.tsx       ← Press dip with optional haptic
│   ├── CityColdStart.tsx        ← Sparse-city progress, invite, and fallbacks
│   ├── BeTheFirst.tsx           ← Restaurant and dish pages below sample floors
│   ├── FirstCityScanNote.tsx    ← First scored scan in a city
│   ├── SegmentedControl.tsx     ← Sliding pill for segmented switches
│   ├── Card.tsx                 ← Elevated surface with hairline border
│   ├── Chip.tsx                 ← Neutral segmented chip
│   ├── StatTile.tsx             ← Tabular metric tile
│   ├── Avatar.tsx               ← Initials on a tinted circle
│   ├── ScoreSparkline.tsx       ← Eight-week Bitter Scale bars
│   ├── DiscoverShareCard.tsx    ← City Go-now top 5 share card
│   ├── PendingSyncBanner.tsx    ← Count of receipts waiting to sync
│   ├── ScanQueueSync.tsx        ← Auto-sync queued receipts on reconnect
│   └── SplashScreen.tsx
│
├── contexts/                    ← React Context providers
│   └── AuthContext.tsx          ← Auth state, login, logout, signup, password reset
│
├── lib/                         ← Services and utilities
│   ├── supabase.ts              ← Supabase client (only import point)
│   ├── api.ts                   ← Screen entry point. Re-exports every query
│   ├── api/                     ← Feature modules behind that entry point
│   │   ├── cache.ts             ← Shared AsyncStorage read and write
│   │   ├── receipts.ts          ← Receipts, photos, line items, best meals
│   │   ├── scanQueue.ts         ← Queue, sync, retry, and delete pending saves
│   │   ├── restaurants.ts       ← Map spots
│   │   ├── leaderboard.ts
│   │   ├── badges.ts
│   │   ├── reviews.ts
│   │   ├── tags.ts
│   │   ├── prices.ts
│   │   ├── ratings.ts           ← Meal ratings and aggregate summaries
│   │   ├── bitter.ts            ← Stored Bitter Scale aggregates
│   │   ├── insights.ts          ← Monthly budget and owner-only insights
│   │   ├── discover.ts          ← Weekly snapshots, Discover lists, city and dish search
│   │   ├── dish.ts              ← Dish detail RPC
│   │   ├── social.ts            ← Posts
│   │   ├── verdicts.ts          ← Go/Avoid verdicts, tally, friends picks
│   │   ├── account.ts           ← Profile, export, account deletion
│   │   ├── premium.ts           ← Subscription read and sync-premium
│   │   ├── moderation.ts        ← Reports, blocks, moderator queue
│   │   ├── opsHealth.ts         ← Moderator and admin operations counts
│   │   ├── coldStart.ts         ← City progress, fallbacks, and editor picks
│   │   ├── errors.ts            ← Crash reports, never throws
│   │   ├── read.ts              ← Retry wrapper for idempotent reads
│   │   └── nutrition.ts         ← Local calorie catalog
│   ├── services/
│   │   ├── realtime.ts          ← Subscription implementation
│   │   ├── receipt.ts           ← Draft create, line-item insert, photo delete
│   │   └── storage.ts           ← Private photo upload
│   ├── exportFiles.ts           ← JSON and receipts CSV download or share
│   ├── alert.ts                 ← Alert.alert on native, window dialogs on web
│   ├── restaurantKeys.ts        ← Shared restaurant and city keys
│   ├── receiptHash.ts           ← Receipt photo hash (MD5 native, SHA-256 web)
│   ├── receiptParser.ts         ← Pluggable receipt parser; default is manual entry
│   ├── receiptReview.ts         ← Review totals, mismatch, and validation
│   ├── localDay.ts              ← Device-local calendar day and IANA zone
│   ├── moderation.ts            ← Report reasons, note cap, hidden badge copy
│   ├── writeErrors.ts           ← Rate-limit message for post, comment, like, follow, and report
│   ├── errorMessages.ts         ← Maps Supabase and network errors to diner-facing copy
│   ├── retry.ts                 ← Idempotent read retries with backoff and jitter
│   ├── connectivity.ts          ← Online/offline from fetch outcomes and navigator
│   ├── scanQueue.ts             ← Offline receipt queue, backoff, and per-user storage
│   ├── uuid.ts                  ← Client-generated receipt request ids
│   ├── coalesce.ts              ← Collapse a burst of async calls into one run
│   ├── drafts.ts                ← Unfinished receipt = total is not greater than 0
│   ├── ratings.ts               ← Meal rating helpers
│   ├── bitterScale.ts           ← Bitter Scale math, bands, confidence, colors
│   ├── bitterCompute.ts         ← Demo and local Bitter Scale aggregation
│   ├── bitterWeights.ts         ← Receipt backing and new-account score weights
│   ├── scoreLimits.ts           ← Daily and weekly rating, review, and verdict caps
│   ├── discover.ts              ← Discover list thresholds and weekly sparkline math
│   ├── dishSearch.ts            ← City dish search filters, ranking, and keyset pages
│   ├── coldStart.ts             ← City unlock floors, fallback ranking, invite links
│   ├── cityInvite.ts            ← Share a biteback:// invite for a sparse city
│   ├── insights.ts              ← Monthly pace, median savings, and local month bounds
│   └── utils.ts                 ← Pure helpers (cal/dollar calc, etc.)
│
├── constants/                   ← App-wide constants
│   └── colors.ts                ← Full color palette + heat map thresholds
│
├── types/                       ← TypeScript type definitions
│   ├── index.ts                 ← All shared types and interfaces
│   └── env.d.ts                 ← Expo env variable type declarations
│
├── assets/                      ← Images, fonts, icons
├── .env                         ← Secrets (gitignored — never commit)
├── .env.example                 ← Committed template, no real values
├── package.json
├── tsconfig.json                ← strict: true
├── jest.config.ts               ← unit tests and coverage thresholds
├── integration/                 ← API + SQL tests against local Supabase
├── e2e/                         ← Playwright tests against the Expo web build
├── scripts/                     ← runners that load local Supabase env
├── supabase/                    ← CLI config, migrations, seed.sql
├── TESTING.md                   ← how to run each suite
└── .github/workflows/ci.yml
```

---

## Navigation Architecture

Expo Router uses the `app/` directory structure as the route tree.
**Modifying file names or locations in `app/` changes live routes.**
Always read this section before touching any file in `app/`.

```
app/_layout.tsx  ←  Root layout
│
│  (reads AuthContext — if authenticated → (tabs), else → (auth))
│
├── (auth)/              ← Stack navigator, shown when logged out
│   ├── index            → /  — Login screen
│   ├── signup           → /signup — Registration screen
│   ├── reset            → /reset — Request a password reset email
│   ├── new-password     → /new-password — Set a password from the recovery link
│   ├── privacy          → /privacy — Privacy policy before sign-in
│   └── terms            → /terms — Terms of use before sign-in
│
└── (tabs)/              ← Bottom tab navigator, shown when logged in
    ├── index            → / (home tab) — Dashboard
    ├── scan             → /scan — Camera + receipt capture
    ├── leaderboard      → /leaderboard — Rankings
    ├── map              → /map — Nearby restaurant value
    ├── profile          → /profile — User profile + badges
    ├── results          → /results — Receipt score details
    ├── history          → /history — All scans, hidden from the tab bar
    ├── restaurant       → /restaurant — Crowd score, visits, reviews, price trend
    ├── dish             → /dish — Dish detail from city, restaurant, and item keys
    ├── compare          → /compare — Two of your meals, or two or three restaurants, side by side
    ├── diner            → /diner — Public diner card
    ├── notifications    → /notifications — Likes, comments, follows, grouped alerts, and hidden-content notices
    ├── notification-settings → /notification-settings — Category toggles
    ├── picks            → /picks — Crowd picks
    ├── discover         → /discover — City Go now, hidden gems, slipping, Avoid
    ├── editor-picks     → /editor-picks — Moderator editor picks for sparse cities
    ├── moderation       → /moderation — Moderator review queue, hidden from the tab bar
    ├── moderation-appeals → /moderation-appeals — Moderator appeals queue
    ├── moderation-log   → /moderation-log — Moderator action log
    ├── moderation-health → /moderation-health — App health for moderators and admins
    ├── appeal           → /appeal — Author appeal for a hidden item
    ├── insights         → /insights — Monthly budget, pace, and value insights
    ├── about            → /about — Version, build, and git commit
    ├── privacy          → /privacy — Draft privacy policy
    ├── terms            → /terms — Draft terms of use
    ├── licenses         → /licenses — Open-source licenses
    └── paywall          → /paywall — Premium checkout, restore, and manage subscription
```

**Crash isolation:** `app/_layout.tsx` wraps the tree in `ErrorBoundary`.
The tab and auth layouts wrap each screen the same way, so one crashing
route leaves the rest of the app up. The fallback offers Try again, which
resets that boundary, and Go home. Raw error text is shown only in
`__DEV__`. Boundaries and the unhandled-promise handler log through
`lib/api.ts` and never throw.

**Offline banner:** Connectivity is inferred from API fetch outcomes.
Two consecutive transport failures mark the app offline. Any successful
fetch marks it online. On web, `navigator.onLine` and the online/offline
events also apply. `useConnectivity()` exposes the flag. A small
accessible banner sits at the top of the root layout. NetInfo is not used.

**Auth gate:** `app/_layout.tsx` checks `AuthContext.user`. If null,
it redirects to `(auth)`. A recovery link signs the diner in and sets
`needsPasswordReset`, which holds them on `/new-password` until the new
password is saved. Never replicate this logic in individual screens —
one source of truth only.

**Deep links:** Not yet configured. When added, document here.

---

## State Management

**Approach:** React Context API
**Location:** `contexts/`

| Context | File | What it manages |
|---|---|---|
| AuthContext | `contexts/AuthContext.tsx` | Supabase auth session, user object, login/logout/signup/password reset |

**Rules:**
- UI-local state (modal open, form values) lives in component `useState`
- Shared cross-screen state that isn't auth goes in a new Context file
  in `contexts/` — do not add new concerns to AuthContext
- No Redux, Zustand, or other state libraries are approved
- AsyncStorage is used for offline-first caching, not as a state store

---

## Data Flow

```
User Action (camera, form, tap)
    ↓
Screen component (app/(tabs)/ or app/(auth)/)
    ↓
lib/api.ts  ←  single import for queries and realtime subscriptions
    ↓
lib/api/<feature>.ts
    ↓
lib/supabase.ts  ←  Supabase client (never import this into screens)
    ↓
Supabase (PostgreSQL + Auth + Realtime + Storage)
    ↓  (response)
lib/api/cache.ts  →  AsyncStorage (cache for offline fallback)
    ↓
Screen state (useState / useEffect)
    ↓
UI render
```

**Key rule:** Screens never import from `lib/supabase.ts` or `lib/services/`
directly. Queries, the offline cache, and realtime subscriptions go through
`lib/api.ts`. `lib/services/realtime.ts` still implements the channels.
`lib/services/receipt.ts` and `lib/services/storage.ts` still implement
draft creation, line-item insert, and photo upload. `lib/api/receipts.ts`
loads those two with `require()` on first use so other API calls do not
pull in `expo-file-system`. Auth session handling stays in `AuthContext.tsx`.

Realtime, beyond the leaderboard and badge channels: the home screen
listens for the signed-in user's receipts and for new posts, profile
listens for that user's row, and an open receipt listens for that
receipt and its line items. Those tables have to be in the
`supabase_realtime` publication. Receipt and line-item events publish
only ids. Anon cannot select those tables; the leaderboard reads
`users` and the community feed reads `posts`, including the snapshotted
calories-per-dollar score. Home, the leaderboard,
and an open receipt coalesce a burst of those events: the first starts
a reload immediately, and further events while it is in flight become
one trailing reload. The open receipt clears its loading spinner when
the newest load finishes, including a silent reload that started during
the first fetch.

---

## Supabase Database Schema

All tables have Row Level Security (RLS) enabled. Queries that
silently return empty results are almost always an RLS policy issue.

### Core Tables

**users**
```
id            uuid  PK (matches Supabase auth.users.id)
email         text
username      text
city          text
country       text   (nullable ISO 3166-1 alpha-2)
total_scans   int   default 0
best_score    float
is_premium    boolean default false
bio           text
dietary_preferences jsonb
time_zone     text   (nullable IANA name)
onboarded_at  timestamptz  (nullable; private to the owner)
created_at    timestamptz
```
A signed-in diner cannot set `is_premium`. Every role except
`service_role` is locked. Profile shows Free plan or Premium and opens
the paywall. RevenueCat webhooks and `sync-premium` update the flag
with the service role. Migrations: `20261218100000_lock_premium.sql`,
`20261229092000_lock_premium_roles.sql`,
`20261230210000_premium_subscriptions.sql`,
`20261230212000_premium_review_fixes.sql`.
Signed-in diners and anon can select public columns (`id`, `username`,
`display_name`, `avatar_url`, `city`, `country`, `total_scans`, `best_value_score`,
`leaderboard_rank`, `created_at`, `updated_at`, `hidden_at`). `bio`,
`dietary_preferences`, `is_premium`, `time_zone`, and `onboarded_at` are private. The owner loads the
full row through `get_own_profile()`. `mark_onboarded()` stamps `onboarded_at`. Migrations:
`20261229094000_private_profile_columns.sql`,
`20261229110000_content_hidden.sql`,
`20261229120000_local_calendar_day.sql`.
Username and display name are capped at 64 characters, bio at 280, and
city at 80. Restaurant and item names are capped at 80. Post captions
are capped at 280. Apply `20261229130000_security_hardening.sql`.
The app writes `time_zone` from `Intl.DateTimeFormat().resolvedOptions().timeZone`
on sign-in or profile load, and only when the value changed. A trigger
rejects a name that is not in `pg_timezone_names`.

**user_subscriptions**
```
user_id         uuid  PK, FK → users.id
entitlement     text
is_active       boolean
expires_at      timestamptz
store           text
environment     text   SANDBOX or PRODUCTION
last_event_id   text
last_event_type text
last_event_at   timestamptz
updated_at      timestamptz
```
Owner-only SELECT. Clients cannot write the row. No receipts, tokens,
or payment details. `get_my_subscription()` returns the caller's row.
Account export includes this record. Deleting the account cascades it.
Migration: `20261230210000_premium_subscriptions.sql`,
`20261230212000_premium_review_fixes.sql`.

**revenuecat_webhook_events**
```
event_id      text  PK
event_type    text
app_user_id   uuid
environment   text
processed_at  timestamptz
processed_ok  boolean
```
Server-only idempotency log. An event counts as a duplicate only after
`processed_ok` is true. Clients cannot read or write it.

**receipts**
```
id            uuid  PK
user_id       uuid  FK → users.id
restaurant    text   (the name the diner typed)
restaurant_key text  (generated from restaurant_name)
location_city text
city_key      text   (generated from location_city)
country       text   (nullable ISO 3166-1 alpha-2, derived from the owner at save time)
total_spent   numeric
total_calories int
score         float  (calories / total_spent)
scanned_at    timestamptz
image_url     text   (private storage key: {userId}/{receiptId}/original.{jpg|png|webp})
image_hash    text   (nullable photo hash: MD5 on native, SHA-256 on web)
receipt_date  date   (nullable diner-reviewed calendar day)
client_request_id uuid (nullable idempotency key, unique per user)
```

**line_items**
```
id            uuid  PK
receipt_id    uuid  FK → receipts.id
name          text
price         numeric
calories      int
```

**item_medians**
```
id            uuid  PK
item_name     text
restaurant_name text  (most common spelling in the group)
restaurant_key  text
city            text
city_key        text
median_price  numeric
median_cals   int
sample_count  int
```

**data_export_events**
```
id            uuid  PK
user_id       uuid  FK → users.id
created_at    timestamptz
```
One row per successful `export_my_data()` call. RLS is on. Clients
cannot read or write the table. The RPC caps a diner at 3 exports in
24 hours. Migration: `20261230010000_export_my_data.sql`.

**user_budgets**
```
user_id         uuid  PK, FK → users.id
monthly_amount  numeric  CHECK > 0 and <= 100000
updated_at      timestamptz
```
Optional monthly food budget in the same dollar units `formatCurrency`
already uses. Owner-only RLS. Clients can SELECT their own row. Writes
go through `set_my_monthly_budget()`, which uses `auth.uid()`. Migration:
`20261229170000_monthly_budget_insights.sql`.

**item_price_history**
```
id              uuid  PK
item_name       text   (lowercased)
restaurant_name text   (most common spelling in the group)
restaurant_key  text   (trim, lowercase, collapsed spaces)
city            text   (blank when unknown)
city_key        text   (same rule as restaurant_key)
week_start      date   (Monday, from the receipt date)
average_price   numeric
sample_count    int
```
Weekly crowd prices. A trigger on `line_items` insert maintains the row.
Clients can read it. They cannot write it. `item_medians` remains the
all-time running average used as a fallback when fewer than two weeks exist.

### Gamification & Social Tables

**badges**
```
id            uuid  PK
name          text   (e.g. "First Bite", "Value Wolf", "Deal Hunter")
description   text
icon          text   (emoji or asset name)
criteria      jsonb  (trigger rules)
```

**user_badges**
```
id            uuid  PK
user_id       uuid  FK → users.id
badge_id      uuid  FK → badges.id
earned_at     timestamptz
```

**app_errors**
```
id            uuid  PK
user_id       uuid  nullable, default auth.uid(), FK → users.id
message       text  capped at 500
stack         text  capped at 4000
screen        text
app_version   text
platform      text
created_at    timestamptz
```
Anon and signed-in clients may insert. A trigger forces `user_id` to
`auth.uid()` or null, truncates long text, and rate-limits the write.
Signed-in diners are capped at 20 reports an hour. Anonymous inserts
share a global cap of 100 an hour. Clients cannot select the table.
`cleanup_app_errors()` deletes rows older than 30 days and is granted
only to `service_role`. Migration: `20261229121000_app_errors.sql`.
Schedule it and `cleanup_read_notifications()` on hosted Supabase as
described in RELEASING.md.

**posts**
```
id                   uuid  PK
user_id              uuid  FK → users.id
receipt_id           uuid  FK → receipts.id
caption              text
calories_per_dollar  numeric  snapshot of the author's scored receipt
likes_count          int      maintained by sync_post_likes_count
created_at           timestamptz
```
`calories_per_dollar` is copied by `snapshot_post_score` on insert from
the author's receipt when `total > 0`. A client-supplied score is ignored.
The community feed reads this column. It does not read the receipt.
`likes_count` starts at 0 on insert. A client-supplied count is ignored.
`comments_count` starts at 0 on insert. A client-supplied count is ignored.
The feed reads `author.display_name` from the post's user. It does not
read the receipt.
`hidden_at` is set by auto-hide or a moderator. Public reads skip a
hidden post. The author still sees it with a "Hidden pending review"
badge. Clients cannot write `hidden_at`.
A Go/Avoid verdict is a post with `verdict` set to `go` or `avoid`.
The optional note is the caption, capped at 280. `restaurant_key` and
`city_key` are derived from a scored receipt the diner owns, or from
the restaurant name and city. One active verdict per diner per
restaurant and city; the diner can edit it. Verdict inserts are capped
at 20 an hour. A hidden verdict cannot be deleted by the author, so it
still occupies the one-per-restaurant slot. `created_at` and the like,
comment, and share counters are server-owned. Migrations, in order:
`20261229150000_restaurant_verdicts.sql`,
`20261229151000_go_verdict_notify_once.sql`,
`20261229152000_verdict_moderation_and_post_locks.sql`.

**post_comments**
```
id            uuid  PK
post_id       uuid  FK → posts.id
user_id       uuid  FK → users.id
body          text  trimmed, 1–280 characters
display_name  text  copied from the author, client value ignored
created_at    timestamptz
```
Signed-in diners can read comments that are not hidden. The author
still reads their own hidden comment. They can insert and delete
only their own. There is no update. The database recounts
`posts.comments_count`. Migration: `20261218070000_post_comments.sql`.
Account export includes the diner's comments. Deleting the post or the
account removes them. A blocked diner's comments stay hidden from the
blocker.

**user_follows**
```
follower_id   uuid  PK, FK → users.id
following_id  uuid  PK, FK → users.id
created_at    timestamptz
```
A diner cannot follow themselves. Signed-in diners can read every
follow. They can insert and delete only rows where they are the
follower. Migration: `20261218080000_user_follows.sql`. Account export
includes the people the diner follows. Deleting either account removes
the row. The home feed can show everyone or only people you follow. The author
can delete their post. Pulling the home list reloads it.

**notifications**
```
id               uuid  PK
user_id          uuid  FK → users.id  recipient
actor_id         uuid  FK → users.id, nullable for a system notice
kind             text  like, comment, follow, go_verdict, content_hidden,
                       content_unhidden, appeal_upheld, appeal_restored,
                       bitter_trend, dish_trend, saved_price_change,
                       budget_reminder, moderation, or account_security
body             text  nullable notice copy for moderation and saved-item kinds
item_name        text  nullable dish name for a saved-dish alert
target_type      text  nullable post, comment, review, or user
target_id        uuid  nullable hidden item
reason           text  nullable report reason category
post_id          uuid  FK → posts.id ON DELETE SET NULL, null for a follow
restaurant_name  text
city             text
read_at          timestamptz
```
Triggers write a row when someone else likes or comments on a post, or
follows the diner. A Go verdict also notifies followers in the same
city, skipping blocks and hidden authors. Each follower is alerted at
most once per verdict. Fan-out is capped at 500 followers, newest
follows first. The same actor, action, and target writes at most one
row in 24 hours, including after a like or follow is undone. A disabled
category is never stored. Moderation and account-security notices are
always stored. A saved restaurant or dish writes an in-app alert when
its rating band moves or its typical price rises or falls by at least
15% and $1. Alerts need 5 samples, 3 distinct visible diners, and
medium or high confidence. The first reliable score sets a baseline
and does not alert. A 7-day cooldown per diner and item, no
duplicate refresh, and a cap of 8 saved-item alerts per diner in 24
hours keep the list quiet. A change held back by the cooldown or the
cap stays pending until a later refresh can deliver it. Restaurant
typical price counts at most 4 receipts per diner. Generation runs
after score refresh and is safe under the existing refresh lock. A scored receipt that puts projected monthly spend
over the diner's budget writes a budget reminder. The recipient can
read the row and mark it read. They cannot insert one. The list groups
similar alerts. Tapping an alert opens the item, or shows that the item
is gone. Mark all as read is available. Hidden authors and blocks stay
out of the list and the unread count. Deleting a post leaves the alert
with a null post. Deleting either account still removes the row.
`cleanup_read_notifications()` deletes read rows older than 90 days and
is granted only to `service_role`. Migrations:
`20261218090000_notifications.sql`,
`20261229091000_notification_followups.sql`,
`20261229220000_notification_preferences.sql`,
`20261229221000_notification_delivery.sql`,
`20261229222000_notification_retention.sql`,
`20261229223000_notification_review_fixes.sql`,
`20261230110000_saved_item_alerts.sql`. Account export includes
the diner's notifications, the actor name, and notification settings.

**dish_favorites**
```
user_id          uuid  PK, FK → users.id
city_key         text  PK
restaurant_key   text  PK
item_key         text  PK
item_name        text
restaurant_name  text
city             text
created_at       timestamptz
```
Owner-only SELECT, INSERT, and DELETE. Keys are normalized on insert.
Account export includes these rows. Deleting the account removes them.
`saved_item_watch` stores the last observed band and typical price for
alert generation. A NULL `last_band` means the score is not reliable
yet. Clients cannot read or write that table. Account export includes
the caller's watch rows. Migration:
`20261230110000_saved_item_alerts.sql`.

**notification_preferences**
```
user_id            uuid  PK, FK → users.id
likes              boolean default true
comments           boolean default true
follows            boolean default true
go_verdicts        boolean default true
bitter_trends      boolean default true
budget_reminders   boolean default true
saved_changes      boolean default true
updated_at         timestamptz
```
Owner-only SELECT. Writes go through `set_my_notification_preferences()`.
A missing row means every category is on.

**post_likes**
```
post_id     uuid  PK, FK → posts.id
user_id     uuid  PK, FK → users.id
created_at  timestamptz
```
One like per diner. The diner can read, insert, and delete only their
own row. Migration: `20261218050000_post_likes.sql`. Account export
includes those rows. Deleting the post or the account removes them.

**restaurant_reviews**
```
id              uuid  PK
user_id         uuid  FK → users.id
restaurant_name text
restaurant_key  text   (`restaurant_key()`, trim, lowercase, collapsed spaces)
city            text
city_key        text   (generated from city)
rating          smallint  1–5
body            text      max 500
display_name    text      snapshot at post time
receipt_id      uuid      nullable
```
One review per user per restaurant key. Public reads skip a hidden
review. The author still sees their own hidden review. Insert, update,
and delete are limited to the author. Deleting the user cascades these
rows. The list pages newest first with a created_at + id cursor. The
average, count, and 1–5 distribution come from
`get_restaurant_review_summary`, which skips hidden reviews.

**item_tags**
```
id            uuid  PK
line_item_id  uuid  FK → line_items.id
tag           text   (normalized label, max 24)
up_votes      int
down_votes    int
```
A diner can tag line items on their own receipt. Clients cannot set the
counters. The crowd score lives on `item_tag_tallies`.

**item_tag_votes**
```
id               uuid  PK
user_id          uuid  FK → users.id
item_name        text
restaurant_name  text
tag              text
vote             smallint  +1 or -1
```
One vote per user per dish, restaurant, and tag. Two lines of the same
dish do not count twice. The voter can read and change only their row.

**meal_ratings**
```
id                 uuid  PK
user_id            uuid  FK → users.id
receipt_id         uuid  FK → receipts.id
line_item_id       uuid  nullable, FK → line_items.id
restaurant_key     text  copied from the receipt
city_key           text  copied from the receipt
item_key           text  nullable, `item_key()` / LOWER(TRIM(item_name)); null for a whole-meal rating
taste              smallint  1–5, nullable
quality            smallint  1–5, nullable
portion            smallint  1–5, nullable
would_order_again  boolean   nullable
note               text      optional, max 280
created_at         timestamptz
updated_at         timestamptz
```
A diner can rate only their own saved receipt (`total > 0`). One
whole-meal row per diner per receipt, and one row per line item.
Taste, quality, and portion are each optional, but at least one is
required. A trigger copies `restaurant_key`, `city_key`, and `item_key`
from the receipt and ignores client-supplied keys. The owner has full
CRUD on their own rows. Other diners cannot select the table. Public
reads go through `get_restaurant_rating_summary` and
`get_item_rating_summaries`, which skip hidden authors and diners the
caller has blocked. Rating inserts are capped at 30 an hour. After a
receipt is saved, and on the saved receipt view, the diner can rate
the meal and expand per-item ratings. The restaurant page shows
aggregate chips and per-item summaries. Migration:
`20261229122000_meal_ratings.sql`. Account export includes the
diner's ratings. Daily cap is 30 ratings per diner. Weekly cap is 8
ratings per diner per restaurant. The rating card shows a subtle note
when either cap is hit. Migration: `20261230020000_score_write_limits.sql`.

**restaurant_bitter_scores / item_bitter_scores**
```
restaurant_key            text
city_key                  text
item_key                  text   (item table only)
restaurant_name           text
city                      text
score                     numeric  0–100 after shrinkage
raw_score                 numeric
band                      text     sweet, solid, meh, or bitter
confidence                text     low, med, or high
sample_count              int
value_score               numeric  calories-per-dollar percentile in the city
taste_score               numeric  taste 1–5 scaled to 0–100
quality_score             numeric
portion_score             numeric
would_order_again_score   numeric
consistency_score         numeric  lower spread of value and taste = higher
prior_mean                numeric
prior_weight              numeric
updated_at                timestamptz
```
Public reads are aggregates only. Clients cannot write these tables.
After rebuild, `generate_saved_item_alerts()` notifies diners who saved
the restaurant or dish when the band or typical price changed and the
sample gates pass. `refresh_bitter_scores()` rebuilds both tables from scored receipts,
line items, and meal ratings, the same trigger-maintained pattern as
crowd prices. Hidden authors are excluded. Blocks are per-viewer, so
the stored score cannot honor them; live rating summaries still skip
diners the caller blocked. Missing components re-normalize the
weights. A sparse city shrinks toward the global mean. Constants:
prior weight 8, city sparse minimum 5, confidence med at 5 samples,
high at 15. Bands: 80+ Sweet deal, 60–79 Solid, 40–59 Meh, under 40
Bitter - avoid. The results screen, restaurant page, map list, and
compare screen show the badge. Migration: `20261229123000_bitter_scale.sql`.

Anti-gaming weights, applied in `refresh_bitter_scores_compute` and in
demo `computeBitterScoreTables`:
- A receipt is backed only when `receipts.score_backed` is true.
  `scan-receipt` records a successful read for that user and image hash
  in `receipt_scan_successes`. When the diner later saves the receipt
  with the same hash, a trigger sets `score_backed` if that scan is
  within 48 hours. A re-scan of an existing row still uses
  `mark_receipt_score_backed()`. Both RPCs are `service_role` only. A
  lock trigger ignores a client insert or update of `score_backed`. `image_url`, `image_hash`, and `receipt_date` do not
  raise the weight. Backed rows weigh 1.0. Unbacked receipts weigh 0.5.
- An account younger than 24 hours, or with fewer than 2 scored
  receipts, multiplies that row by 0.4. Otherwise the account factor
  is 1.0.
- One diner contributes at most 4 scored receipts and 4 ratings to one
  restaurant and city, and 4 item ratings per dish. Extra rows stay on
  the receipt and do not move the stored score.
- When every included row has the same weight, the averages match the
  previous unweighted math, so ordinary seed and single-visit data stay
  stable. Refresh stays limited to the affected cities.
- Six or more meal ratings for one restaurant and city in 2 hours from
  new accounts flag those ratings. Flagged rows stay stored for the
  diner and drop out of score refresh until a moderator clears or
  confirms the flag on the review queue. Migrations:
  `20261230021000_bitter_score_weighting.sql`,
  `20261230022000_score_burst_moderation.sql`,
  `20261230025000_score_anti_gaming_review_fixes.sql`,
  `20261230026000_receipt_score_backed.sql`,
  `20261230027000_score_backed_from_scan_hash.sql`.

**restaurant_bitter_score_weeks**
```
restaurant_key  text
city_key        text
week_start      date     Monday of the UTC week
score           numeric
band            text
sample_count    int
```
One aggregate snapshot per restaurant, city, and UTC week. Public reads
are aggregates only. Clients cannot write the table.
`snapshot_bitter_score_weeks(city_keys)` upserts the current
`restaurant_bitter_scores` for the current UTC week and is granted only
to `service_role`. `refresh_bitter_scores()` snapshots the affected
cities after scores rebuild. Discover lists and city search read these
aggregates. Migration: `20261229125000_bitter_weekly_discover.sql`.

**ops_job_runs**
```
job_name       text  PK
ran_at         timestamptz
rows_affected  int
```
Last successful run of `cleanup_app_errors` and `cleanup_read_notifications`.
Clients cannot read or write the table. The cleanup functions upsert the
row. Migration: `20261230040000_ops_health.sql`.

**receipt_scan_refunds**
```
id          uuid  PK
user_id     uuid  FK → users.id
created_at  timestamptz
```
One row when `refund_receipt_scan` gives a charged scan back after a
provider failure. Clients cannot read the table. The health RPC counts
rows per day and does not return user ids.

**item_tag_tallies**
```
item_name        text
restaurant_name  text
tag              text
up_votes         int
down_votes       int
```
Distinct-diner counts for the same dish at the same restaurant. The vote
trigger locks the row, then recounts, so concurrent votes cannot overwrite
each other with a partial sum.

### Heat Map Score Thresholds

These are defined in `constants/colors.ts` and must be used everywhere
a score is displayed. Do not hardcode these numbers elsewhere.

```
EXCELLENT: score >= 150   →  #00D9A3 (teal / green)
FAIR:      50 <= score < 150  →  #F5A623 (amber)
POOR:      score < 50     →  #E74C3C (red)
```

### Database functions

Defined in `supabase/migrations` and covered by `integration/`:

- `recalculate_user_stats` sets `total_scans` to the count of that user's receipts with `total > 0`, and `best_value_score` to the max calories per dollar. A draft does not count. Saving the same receipt again does not add a scan. Deleting the last scored receipt clears both. The stored `leaderboard_rank` is always cleared. A receipt change updates that diner only. `refresh_leaderboard_ranks` does not rewrite other users. A per-user advisory lock runs before the recount. `saveReceipt` does not write these columns.
- `list_scoped_diner_leaderboard(period, scope, limit, offset, country, city)` returns rank, user id, display name, city, country, score, scan count, and the viewer's rank. Scope is `global`, `country`, or `city`. Weekly uses scored receipts since the UTC Monday `week_start`. All-time uses `best_value_score`. Hidden diners are excluded. The diner board also drops users the viewer blocked. Limit is clamped to 1–100 and offset to 0–10000. `list_scoped_restaurant_leaderboard` ranks Bitter Scale scores with at least 5 samples and med or high confidence. Weekly restaurant rank uses the current UTC week snapshot. A restaurant is in a country when any visible scored receipt for that restaurant and city has that country. `receipts.country` is derived server-side from the owner's profile; a client-supplied value is ignored. Migrations: `20261229140000_city_country_leaderboards.sql`, `20261229141000_receipt_country_server_derived.sql`.
- `list_leaderboard(period, city, limit, offset)` returns rank, user id, display name, city, score, and scan count for one page. It does not return bio, dietary preferences, premium status, or other profile fields. Rank is computed over the filtered board before the page is applied. `alltime` uses `best_value_score` for users with scans. `weekly` uses the max calories per dollar and the count of receipts with `total > 0` and `created_at` in the last 7 days. An empty city means every city. Limit is clamped to 1–100. The leaderboard screen still asks for the top 50. Migration: `20261218030000_leaderboard_read_ranks.sql`. Direct `select` of public `users` columns is still allowed so the feed, diner page, and notification actor names can load. Private columns are not granted. The owner reads the full row through `get_own_profile()`. Realtime can still deliver a change. The published `users` columns are only `id`.
- `get_own_profile()` returns the signed-in diner's full `users` row, including bio, dietary preferences, and premium. Migration: `20261229094000_private_profile_columns.sql`.
- `list_scanned_restaurant_names()` returns distinct restaurant names from the caller's receipts with `total > 0`. Crowd picks use that list. Drafts are skipped. Migration: `20261229093000_scanned_restaurant_names.sql`.
- Idempotent reads retry up to 3 times with a 300ms base, exponential backoff, and jitter. 4xx responses are not retried except 408 and 429. Writes are not retried. `lib/errorMessages.ts` maps raw Supabase and network errors to short diner-facing sentences.
- Write rate limits take a transaction-scoped advisory lock per user and kind, then count. Rows older than one hour are pruned on the next write of that kind. Caps stay 10 posts, 30 comments, 60 likes, 30 follows, 20 reports, and 30 meal ratings. A rejected write still raises `Too many writes. Try again later.` Screens show that message. Migrations: `20261218110000_write_rate_limits.sql`, `20261229090000_write_rate_limit_lock.sql`, `20261229122000_meal_ratings.sql`.
- Score writes also have daily and weekly caps: 30 ratings, 10 reviews, and 20 verdicts per diner per UTC day; 8 ratings, 2 reviews, and 3 verdicts per diner per restaurant per 7 days. The rejected write raises a diner-facing sentence. Review upserts of an existing row do not count again. Migration: `20261230020000_score_write_limits.sql`.
- `get_restaurant_verdict_tally(restaurant, city)` returns Go count, Avoid count, total, and Go percent. It is SECURITY DEFINER and skips hidden posts, hidden authors, and diners the caller blocked. `list_friends_go_picks(city, limit, offset)` returns restaurants that people the caller follows marked Go in that city in the last 30 days.
- `get_restaurant_rating_summary(restaurant, city)` and `get_item_rating_summaries(restaurant, city)` return count, average taste, average quality, average portion, would-order-again percent, and `last_rated_at`. Item summaries are one row per `item_key`. Both are SECURITY DEFINER and STABLE, skip hidden authors and blocked diners, and do not return individual ratings. A blank city aggregates every city. Migration: `20261229122000_meal_ratings.sql`.
- `refresh_bitter_scores()` rebuilds `restaurant_bitter_scores` and `item_bitter_scores`. Triggers on receipts, line items, meal ratings, and `users.hidden_at` mark the affected cities dirty and refresh those cities when the score lock is free. The function is SECURITY DEFINER with `search_path = public, pg_temp`. Clients can SELECT the score tables and cannot write them. Migration: `20261229123000_bitter_scale.sql`. After the rebuild it upserts the current UTC week into `restaurant_bitter_score_weeks` for the affected cities, rebuilds `city_dish_scores`, and generates saved-item alerts. `refresh_bitter_scores_incremental()` rebuilds dirty cities only. `refresh_bitter_scores_full()` and `refresh_bitter_scores()` with no city list rebuild every city for recovery. A scoped refresh also snapshots and alerts any sparse city whose stored score changed because the global prior moved, and it leaves that sparse city's dirty mark in place unless the city was in the requested rebuild list. Compute uses set-based percentile ranks and upserts score rows. Migration: `20261230120000_score_refresh_scale.sql`.
- `snapshot_bitter_score_weeks(city_keys)` upserts weekly Bitter Scale snapshots. EXECUTE is revoked from anon and authenticated. Migration: `20261229125000_bitter_weekly_discover.sql`.
- `list_discover_cities()`, `list_discover_restaurants(city, list, limit, offset)`, `search_city_restaurants(city, query, limit, offset)`, and `list_restaurant_bitter_weeks(restaurant, city)` are SECURITY DEFINER reads that return aggregates only. Discover lists: Go now is score 60+ with medium or high confidence and at least 5 samples; Hidden gems are score 60+ with 2–7 samples and at most 4 public reviews; Slipping is the largest drop versus the snapshot from 4 weeks ago, minimum 5 samples and a drop of at least 1; Avoid is the Bitter band with medium or high confidence and at least 5 samples. Search is city-scoped `ILIKE` on `restaurant_name` with literal characters escaped, paged, and can use `restaurant_bitter_scores_city_name_idx` or the trigram index `restaurant_bitter_scores_name_trgm_idx`. Hidden authors stay out of the stored scores. Review counts skip hidden reviews and hidden authors. Blocks remain per-viewer on live rating summaries.
- Cold start: `get_city_progress(city)` returns aggregate scan and diner counts, unlock flags, same-country fallback cities by backed scan volume, and editor picks while the city is below the Go/Avoid floor. Unlock follows the server: one restaurant must meet the sample and diner floors. Hidden authors, the viewer's blocks, drafts, and unbacked receipts stay out of unlock counts. Unbacked scored receipts still appear in `scan_count`. Scores stay hidden until the existing sample floors. `city_editor_picks` is keyed by city and country and is reachable only through RPCs. Diners see picks labeled Editor's pick, with no scores. Migration: `20261230200000_city_cold_start.sql`.
- `compare_restaurants(restaurants, cities)` returns aggregate scores, taste, quality, value, typical price, calories per dollar, recent trend, sample size, confidence, and shared dishes for up to three restaurant and city pairs. Hidden authors and the viewer's blocks stay out of live price and calorie aggregates. The per-diner receipt cap matches the stored score. The payload never includes receipt ids, user ids, or private profile columns. EXECUTE is granted to `authenticated`, not `anon`. Apply `20261230140000_compare_restaurants.sql`.
- `get_dish_detail(city, restaurant, item)` returns one aggregate for that dish: names, typical price and calories with ranges, calories per dollar, Bitter Scale score, band, and confidence from `item_bitter_scores`, weekly Bitter history from `item_bitter_score_weeks` when snapshots exist, weekly median price history from capped line items, taste/quality/portion averages, would-order-again rate, top tags, sample count, and up to 5 cheaper or better-value similar dishes in the same city. Hidden authors stay out. Blocked diners are removed for the viewer, and typical price, calories, sample count, and calories per dollar are recomputed the same way `search_city_dishes` does. `score_excluded` ratings stay out. One diner contributes at most `bitter_user_receipt_cap()` receipts and `bitter_user_rating_cap()` ratings. EXECUTE is granted to `authenticated`, not `anon`. Discover dish rows and restaurant item rows open `/(tabs)/dish` with `city_key`, `restaurant_key`, and `item_key`. Migration: `20261230050000_dish_detail.sql`. Migration `20261230051000_dish_detail_review_fixes.sql` prevents clients from reading `item_bitter_score_weeks` directly and removes a dish's history in the affected city when no visible score remains. A viewer who blocked every contributor gets no dish.
- `city_dish_scores` stores one public dish aggregate per city, restaurant, and `item_key`: display names, typical price, typical calories, calories per dollar, Bitter Scale score, band, confidence, sample count, last seen time, and vegetarian tag tallies. Hidden authors are excluded. One diner contributes at most 4 receipts and 4 non-excluded ratings to one dish. Ratings with `score_excluded` stay out of the sample. Clients cannot write the table. `refresh_city_dish_scores(city_keys)` rebuilds only the requested cities after `refresh_bitter_scores`. Migration `20261230028000_city_dish_search_anti_gaming.sql` restores that hook after the anti-gaming score functions. `search_city_dishes` is a SECURITY DEFINER read granted to `authenticated`, not `anon`. It matches `item_key` case-insensitively, bounds query length at 80 and page size at 50, filters max price, min calories, last 30 or 90 days, and vegetarian tags when the signed-in profile is vegetarian or vegan, and pages with a keyset cursor. Dishes with fewer than 2 samples stay off the list. Rows with at least 5 samples rank above sparser dishes. Blocked authors are removed for the viewer. Results never include receipt ids or user ids. Discover has a Restaurants / Dishes switch on the existing search. Migration: `20261230000000_city_dish_search.sql`.
- `get_ops_health(p_days)` returns aggregate operations counts for a moderator or admin: app errors per day, top redacted error fingerprints, receipt scan usage (fresh charged scans, actual cache hits, refunded provider failures, users at the daily limit), today's global scan cap, open reports, pending appeals, pending score-burst flags, currently hidden items, data exports per day, on-device photo pre-check counts (passed, warned, overridden, retaken), the last cleanup timestamps, the last score refresh, dirty city count, and a stale-refresh flag. `p_days` is 1, 7, or 30. The RPC does not return user ids, stacks, cache payloads, or private profile columns. Apply `20261230040000_ops_health.sql`. Also apply `20261230041000_ops_health_review_fixes.sql` and redeploy `scan-receipt`. That migration adds `ops_metric_events`, an anonymous server-only record of cache hits and export requests, retained for 31 days by the error cleanup job. Apply `20261230130000_scan_precheck_metrics.sql` so a signed-in diner can call `log_scan_precheck` with pass, warn, override, or retake. The RPC stores no photo, hash, or user id on `ops_metric_events`. Apply `20261230149000_ops_health_score_refresh_precheck.sql` so App health keeps both the photo pre-check counts and the score-refresh fields after those migrations.
- `get_my_notification_preferences()` and `set_my_notification_preferences(...)` read and write the signed-in diner's category toggles. `list_my_notifications` and `unread_notification_count` skip hidden authors and blocks. `mark_all_notifications_read` marks the caller's unread rows. `try_insert_notification` is the server insert path and is not a client RPC. `cleanup_read_notifications()` is granted only to `service_role`.
- Public functions, including `SECURITY DEFINER` ones, set a `search_path` that includes `pg_temp` last.
- `check_and_award_badges` runs after that stats trigger on insert, update, and delete. First Bite is 1 scan, Deal Hunter is a best score of 150+, Value Wolf is 10 scans. A badge is removed when the user no longer qualifies.
- Crowd prices are rebuilt from line items on receipts with `total > 0`. Inserting, editing, or deleting a line item, renaming the restaurant, or deleting the receipt refreshes `item_medians` and `item_price_history` for the affected item. A line item on an unfinished draft does not count until that receipt is saved. Migration: `20261218020000_receipt_edits_refresh_crowd.sql`.
- `replace_receipt_line_items` replaces one saved receipt's line items in a single transaction. The owner calls it through `replaceReceiptLineItems`. A failed call leaves the previous items in place. Retained items keep their IDs (matched by ID, or by name when no ID is sent), so their meal ratings and notes survive the edit. Removing an item deletes its rating.
- An unfinished draft stays on the owner's receipt history, labeled unfinished. Opening it returns the edit form, including the stored photo. Discard calls `deleteOwnReceipt`, which removes the private photo and then the row. Share and reviews stay on saved receipts. The sample session (`EXPO_PUBLIC_DEMO=1`) uses the same total rule.
- A saved receipt opens read-only. Edit changes the restaurant, city, date, subtotal, tax, tip, total, calories, and line items. Delete confirms, then `deleteOwnReceipt` removes the photo and the row. Only the owner can update or delete. The sample session replaces items in memory.
- Before a new scan is scored, results is a review form. `updateDraftReceipt` can store restaurant, city, tax, and `receipt_date` on the draft while `total` stays 0. `saveReceipt` writes the corrected values, including diner-entered tax and `receipt_date`. It never writes `created_at`. Tip is not a separate column: it is the remainder of total after subtotal and tax. A blank date stays null. A filled date must be a real calendar day and not in the future on the device. A date more than 1 year back can still be saved and shows a warning. The saved receipt shows `receipt_date` as Date, or `created_at` when the reviewed date is empty.
- `delete_own_account()` deletes the signed-in user's profile (receipts cascade) and auth user, and removes that user's objects in the `receipt-images` bucket. Profile calls it through `deleteOwnAccount` in `lib/api.ts`.
- `export_my_data()` returns the signed-in diner's own data as JSON: profile including private columns and account email, receipts and line items, meal ratings, reviews, favorites, dish favorites, saved-item watch rows, tag votes, posts, comments, likes, follows, notifications, notification preferences, budget, moderation notices, appeals, reports, blocks, and earned badges. Other diners appear only as a public id and display name. A hidden author's display name is omitted. The caller's own hidden content stays in the export. Notifications hidden by a block or a hidden author are omitted, matching `list_my_notifications`. `data_export_events` records each export. A fourth export in 24 hours raises `Too many exports. Try again later.` Clients cannot read that table. Profile calls the RPC through `exportUserData`, then writes a JSON file and a receipts CSV. Native uses the cache directory and the share sheet, then deletes those cache files. Web downloads both files. Demo mode uses the same sample export and the same daily cap. The export includes the caller's own `receipts.score_backed` and `meal_ratings.score_excluded`. It does not include `score_flag_id` or `score_abuse_flags`. Migrations: `20261230010000_export_my_data.sql`, `20261230015000_export_notification_blocks.sql`, `20261230029000_export_score_flags.sql`.
- `restaurant_key(name)` and `city_key(city)` trim, lowercase, and collapse whitespace. TypeScript helpers in `lib/restaurantKeys.ts` use the same rule. Reviews, favorites, map spots, crowd picks, price history, item medians, and tag tallies match on these keys. Receipts keep the name and city the diner typed. A grouped row shows the most common spelling. Leaderboard city matching stays exact. Migration: `20261229100000_restaurant_city_keys.sql`.
- `list_restaurant_spots(city, limit, offset)` groups scored receipts by restaurant key and city key. It returns the most common name and city, nullable coordinates, best calories per dollar, and scan count. It does not return receipt photos, OCR text, or user ids. An empty city returns every city. Limit and offset page the result. A call with no arguments still returns every grouped spot. The map and crowd picks pass the diner's city. `location_lat` and `location_lng` already exist on receipts and stay optional. There is no geocoding API.
- Query indexes from `20261229101000_query_indexes.sql`: `receipts (user_id, created_at DESC)` for a diner's newest scans, `receipts (restaurant_key, city_key)` where `total > 0` for spot and crowd rebuilds, and key lookups on `item_price_history` and `item_medians`.
- `get_restaurant_review_summary(restaurant, city)` returns the review count, average rating, and 1–5 distribution for one restaurant key. A blank city aggregates every city. Hidden reviews are excluded. Migration: `20261229102000_review_summaries.sql`. Receipt history, the community feed, restaurant reviews, and notifications page with a keyset cursor and an id tiebreaker.
- Content reports live in `content_reports`. A diner can insert and read only their own rows. One open report per reporter per target. A diner cannot report their own post, comment, review, or profile. Report inserts are capped at 20 per hour with the same write-rate lock as posts. Three distinct open reports hide the target (`content_hide_threshold()`). Hidden-author checks use `is_user_hidden()`, a SECURITY DEFINER helper that returns only a boolean, because a hidden profile is invisible under users RLS. Migrations: `20261229110000_content_hidden.sql`, `20261229111000_content_reports.sql`, `20261229114000_hidden_author_visibility.sql`.
- Moderators and admins are rows in `user_roles` with role `moderator` or `admin`. A diner cannot grant that role. `is_moderator()` is true for both roles and gates the review-queue screen. `list_open_content_reports`, `hide_content_target`, `unhide_content_target`, and `review_content_reports` raise permission denied for anyone else. Assign a moderator on hosted Supabase with the service role. Replace the uuid; do not commit a real user id:

```sql
INSERT INTO public.user_roles (user_id, role)
VALUES ('00000000-0000-0000-0000-000000000000', 'moderator')
ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
```

  Migration: `20261229112000_moderator_roles.sql`. The sample session treats a sign-in whose email local part starts with `moderator` as a moderator.
- Hiding or unhiding a post, comment, review, or verdict writes one in-app notice for the author. The copy names the item, the reason category, and that the author can appeal. Reporter identities stay out of the notice. Blocks skip the notice. Apply `20261229190000_moderation_notices.sql`.
- `moderation_actions` is an append-only log of hide, unhide, role change, and appeal decisions. Moderators read it through `list_moderation_actions`. Apply `20261229191000_moderation_actions.sql`.
- Automatic hides from the report threshold store `automatic = true` and a null actor. The action log labels those rows "Automatic (report threshold)". A null actor with `actor_deleted = true` is a deleted moderator account. Any other null actor is labeled "System". Historical rows are marked automatic only when they match the auto-hide pattern: a hide, no actor, and at least 3 reports. Apply `20261229231000_moderation_action_automatic.sql`.
- An author can appeal a hidden post, comment, review, or verdict once, with a reason up to 500 characters. Appeal inserts are capped at 5 an hour. Moderators uphold or restore from `list_open_content_appeals`. Apply `20261229192000_content_appeals.sql`.
- A moderator can delete their own account. The role-removal log stores a null actor when that user row is already gone. Apply `20261229193000_moderation_log_account_delete.sql`.
- A hide with no reports tells the author the item was hidden by a moderator. The action log returns the actor name, or a deleted account, plus a short target excerpt. Apply `20261229194000_moderation_notice_and_log_details.sql`.
- A diner can block another diner in `user_blocks`. The blocker no longer sees that diner's posts or comments. Migration: `20261229113000_user_blocks.sql`.
- `find_possible_duplicate_receipts(restaurant, city, total, day, image_hash, exclude_id)` returns up to five of the caller's scored receipts that match the same restaurant key, city key, total, and calendar day, or the same `image_hash`. Drafts are skipped. The function is SECURITY INVOKER. The day is `COALESCE(receipt_date, (created_at AT TIME ZONE own_time_zone())::date)`, where `own_time_zone()` is the caller's `users.time_zone` or `UTC` when that column is null. The client passes the device's local day. Old receipts with a null hash match only on the details rule. Migrations: `20261229103000_duplicate_receipts.sql`, `20261229104000_receipt_date.sql`, `20261229120000_local_calendar_day.sql`.
- Diner-facing day buckets use the local calendar: current scan streak, consecutive-day badges, duplicate same-day matching, and week in review (today plus the previous six local days). Client math goes through `lib/localDay.ts`. Demo mode uses the same helper.
- `get_my_monthly_insights(month)` returns the signed-in diner's scored receipts for that local month: spend, optional budget, pace projection, receipt count, average calories per dollar, average Bitter Scale of unique places, savings versus `item_medians` clamped to ± the median, and the top 3 meals at or above 50 cal/$. Drafts and poor-value meals are skipped. Month bounds use `COALESCE(receipt_date, created_at AT TIME ZONE own_time_zone())`. Home shows a banner when the current month's projected spend exceeds the budget. Apply `20261229230000_insights_best_value_threshold.sql`.
- These windows stay global and are not converted to each diner's zone: `list_leaderboard` weekly rank is scored receipts in the last 7×24 hours from `now()`; the scoped diner and restaurant weekly boards use the UTC Monday `week_start`; `item_price_history.week_start` is the crowd Monday from `created_at`; `priceHistorySince` is a rolling 26-week crowd lookup.
- `receipts.image_url` stores the private object key `{userId}/{receiptId}/original.{ext}` so `scan-receipt` can download it with the owner's session. The results screen shows a signed URL. The app deletes that object through the Storage API before deleting the receipt or the account. SQL deletes of `storage.objects` are rejected. Migration: `20261212200000_private_receipt_images.sql`.
- `scan-receipt` reads a receipt photo with an OpenAI-compatible vision model. It requires a JWT, caps image size and item count, caches by the diner's image hash, and falls back to a second provider after a 429 or 5xx. JPEG photos are oriented, rotated when a sideways receipt is detected, contrast-stretched when faded, and upscaled when small. Deskew is not applied. Quality is measured before the contrast stretch so faded photos still warn. Only purchased food items are kept: modifiers attach to the parent, discounts stay as amounts, and payment, deposit, and running-subtotal lines are dropped. The arithmetic check accepts tax-inclusive totals, optional tips, and surcharges. A second vision call runs only after a real miss, uses the primary model rather than the fallback provider, and does not charge another scan. The fallback provider is used only when the first call times out or returns 429/5xx. Low extraction confidence asks the diner to check the items or retake the photo. If the model marks the date as not fully legible, or the normalized date disagrees with `dateAsPrinted`, review asks the diner to confirm the date before saving. Payment words such as cash, change, tender, and bar drop a line only when the rest of the line is a payment description or amount. Daily caps come from `users.is_premium`: free 10, premium 100, plus a global cap of 2000. A provider error, timeout, or failure of both providers refunds that scan with `refund_receipt_scan`. A `not_receipt` or `unreadable` result still counts. `get_my_scan_quota()` returns scans used, remaining, and tier for the signed-in diner. A client-supplied premium flag is ignored. Failures open the review screen for manual entry. Token usage, model, and estimated cost are stored in private `receipt_scan_usage`. `nutrition-lookup` maps item names through USDA FoodData Central, prefers Survey (FNDDS) and SR Legacy, converts per-100 g values to a serving, caches hits and 24-hour misses, and leaves calories editable when there is no match. Apply `20261229180000_receipt_scan_and_nutrition.sql`, `20261230070000_keep_free_line_items.sql`, `20261230071000_scan_usage_and_nutrition_misses.sql`, and `20261230072000_ops_health_scan_cost.sql`, set the secrets above, and deploy both functions. Web uploads downscale to a 1600px long edge at JPEG 0.7. Native Expo Go downscales baseline JPEG photos to the same 1600px long edge with a pure TypeScript codec (`lib/jpegResize.ts`), because `expo-image-manipulator` is not an approved package. Other formats, and any failure, keep the original photo. `nutrition-lookup` ignores USDA results that share no word with the item name, so an unknown item stays manual instead of getting unrelated calories.
- Offline receipt saves persist in a per-user queue. Native stores a JSON file and a copied photo under `documentDirectory/scan-queue/{userId}/`. Web uses `localStorage`. Each entry has a `client_request_id`. `saveReceipt` writes that id; a retried insert that hits `UNIQUE (user_id, client_request_id)` returns the existing receipt. Sync reruns `find_possible_duplicate_receipts` and shows the same warning as a normal save. Automatic retries use exponential backoff and stop after 3 failures until the diner taps Retry. The queue is keyed by user id so a later sign-in cannot sync another diner's items. Migration: `20261229124000_offline_scan_queue.sql`.

---

## Environment Variables

Accessed only through `lib/supabase.ts`. Never read `.env` directly.
Never hardcode these values anywhere in the codebase.

```
EXPO_PUBLIC_SUPABASE_URL                 Supabase project URL
EXPO_PUBLIC_SUPABASE_ANON_KEY            Supabase anonymous key (safe for client)
EXPO_PUBLIC_REVENUECAT_IOS_KEY           RevenueCat public iOS SDK key
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY       RevenueCat public Android SDK key
EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID    optional, default premium
```

Edge Function secrets, set with `supabase secrets set` and never shipped
in the app:

```
VISION_API_KEY                 required for automatic receipt reading
VISION_API_BASE_URL            default https://api.x.ai/v1
VISION_MODEL                   required; recommend grok-4.20-0309-non-reasoning
VISION_FALLBACK_BASE_URL       optional second OpenAI-compatible endpoint
VISION_FALLBACK_MODEL          optional fallback model; grok-4.5 is the recommended xAI fallback
VISION_FALLBACK_API_KEY        optional fallback key; defaults to VISION_API_KEY
VISION_TIMEOUT_MS              default 20000 per primary attempt
VISION_FALLBACK_TIMEOUT_MS     default 40000 per fallback attempt; grok-4.5 can exceed 20s
VISION_TOTAL_BUDGET_MS         default 65000 for the whole scan, including one arithmetic retry
VISION_FREE_DAILY_CAP          default 10
VISION_PREMIUM_DAILY_CAP       default 100
VISION_DAILY_GLOBAL_CAP        default 2000
USDA_API_KEY                   FoodData Central key; DEMO_KEY works locally
REVENUECAT_WEBHOOK_AUTH        Authorization secret for revenuecat-webhook
REVENUECAT_SECRET_API_KEY      RevenueCat REST secret for sync-premium
REVENUECAT_ENTITLEMENT_ID      optional, default premium
REVENUECAT_API_BASE_URL        optional, default https://api.revenuecat.com
```

Example primary endpoints: xAI `https://api.x.ai/v1`, OpenAI
`https://api.openai.com/v1`, Gemini
`https://generativelanguage.googleapis.com/v1beta/openai`.

`.env` is gitignored. `.env.example` is committed with empty values
as a template.

---

## Approved Dependencies

**The agent may only use packages listed here.** If a goal needs
an unlisted package, add it to GOALS.md under "Blockers" and do not
install it.

### Core Framework
```
react                          (Expo-managed version)
react-native                   (Expo-managed version)
expo                           (current SDK)
typescript                     strict mode
```

### Navigation
```
expo-router                    file-based routing
@react-navigation/native       peer dependency
@react-navigation/bottom-tabs  tab navigator
```

### Backend & Data
```
@supabase/supabase-js          Supabase client
@react-native-async-storage/async-storage   offline cache
```

### Camera & Media
```
expo-camera                    receipt capture
expo-image-picker              gallery fallback
expo-file-system               read the captured photo before upload
```

### UI
```
lucide-react-native            icons
expo-linear-gradient           gradient UI elements (if used)
```

### Testing (devDependencies only — not shipped in the app)
```
jest                           unit test runner
@testing-library/react-native  component testing
@testing-library/jest-native   custom matchers
jest-expo                      Expo Jest preset
ts-jest                        integration tests in Node
@types/jest
@types/node                    integration and e2e TypeScript
@playwright/test               end-to-end tests against the Expo web build
eslint                         `npm run lint` (expo lint)
eslint-config-expo             Expo ESLint preset
```

The Supabase CLI (`supabase` 3.6.0) is a local/CI binary, not an npm runtime
dependency. Integration and e2e tests use it to boot Postgres, Auth, PostgREST,
and Storage. See TESTING.md.

### Utilities
```
expo-constants                 app config access
expo-status-bar                status bar control
expo-sharing                   native share sheet for the score card
```

### Sharing
```
react-native-view-shot        capture the branded score card (bundled in Expo Go)
```

### Maps
```
react-native-maps              nearby restaurant pins (bundled in Expo Go; no web build)
```

### Purchases
```
react-native-purchases         RevenueCat SDK 11.x for Expo SDK 54
```

### Future (Not Yet Approved — Do Not Install)
```
# Receipt reading uses the scan-receipt Edge Function and a vision model.
# Calorie lookup uses USDA FoodData Central through nutrition-lookup.
```

### Explicitly Forbidden
```
# redux / @reduxjs/toolkit  — not needed, Context is sufficient
# moment / moment-timezone  — use Intl or date-fns if dates needed
# lodash                    — use native JS equivalents
```

---

## Key Invariants

Rules that must always be true. Agent must never write code that
violates these.

1. All Supabase operations go through `lib/api.ts` — screens and
   components never import `lib/supabase.ts` or `lib/services/` directly

2. All colors and score thresholds come from `constants/colors.ts` —
   no hex values or score numbers hardcoded anywhere else

3. Auth state is managed exclusively by `AuthContext.tsx` — no
   auth logic in individual screens

4. The `android/` and `ios/` directories (if they exist as a bare
   workflow export) are never modified by the agent

5. `.env` is never read directly and never committed — environment
   values are accessed only through the Expo public variable system
   in `lib/supabase.ts`

6. Every Supabase query has a try/catch and surfaces errors to the
   UI — silent failures are not acceptable

7. Receipt score calculation logic lives only in `lib/utils.ts` —
   never recalculate cal/dollar inline in a component

---

## Screen Inventory

| Screen | File | Route | Purpose |
|---|---|---|---|
| Login | `app/(auth)/index.tsx` | `/` (logged out) | Email/password login |
| Signup | `app/(auth)/signup.tsx` | `/signup` | New user registration |
| Reset | `app/(auth)/reset.tsx` | `/reset` | Request a password reset email |
| New password | `app/(auth)/new-password.tsx` | `/new-password` | Set a password from the recovery link |
| Dashboard | `app/(tabs)/index.tsx` | `/` (logged in) | Scan count, best score, recent meals |
| Scan | `app/(tabs)/scan.tsx` | `/scan` | Camera capture, gallery upload |
| Leaderboard | `app/(tabs)/leaderboard.tsx` | `/leaderboard` | Global, country, and city diner and restaurant rankings |
| Map | `app/(tabs)/map.tsx` | `/map` | Nearby best-value restaurants |
| Restaurant | `app/(tabs)/restaurant.tsx` | `/restaurant` | Crowd score, your visits, reviews, price trend, and save |
| Dish | `app/(tabs)/dish.tsx` | `/dish` | Typical price, score, ratings, tags, nearby dishes, and save |
| Compare | `app/(tabs)/compare.tsx` | `/compare` | Two of your meals, or two or three restaurants, side by side |
| Diner | `app/(tabs)/diner.tsx` | `/diner` | Public name, city, score, follow, and shared posts |
| Notifications | `app/(tabs)/notifications.tsx` | `/notifications` | Likes, comments, follows, saved-item changes, grouped alerts, hidden-content notices, and mark all as read |
| Notification settings | `app/(tabs)/notification-settings.tsx` | `/notification-settings` | Category toggles for in-app alerts |
| Picks | `app/(tabs)/picks.tsx` | `/picks` | Crowd picks from city scores |
| Discover | `app/(tabs)/discover.tsx` | `/discover` | City Go now, hidden gems, slipping, Avoid, search, sparse-city progress, and a Top 5 share card |
| Editor's picks | `app/(tabs)/editor-picks.tsx` | `/editor-picks` | Moderator notes for a city without crowd scores |
| Moderation | `app/(tabs)/moderation.tsx` | `/moderation` | Open reports, hidden from the tab bar |
| Appeals queue | `app/(tabs)/moderation-appeals.tsx` | `/moderation-appeals` | Open appeals, hidden from the tab bar |
| Action log | `app/(tabs)/moderation-log.tsx` | `/moderation-log` | Moderator action log, hidden from the tab bar |
| App health | `app/(tabs)/moderation-health.tsx` | `/moderation-health` | Aggregate operations counts for moderators and admins |
| Appeal | `app/(tabs)/appeal.tsx` | `/appeal` | Author appeal for a hidden item |
| Insights | `app/(tabs)/insights.tsx` | `/insights` | Monthly budget, pace, savings, and best-value meals |
| About | `app/(tabs)/about.tsx` | `/about` | App version, build number, and git commit |
| Privacy | `app/(tabs)/privacy.tsx` | `/privacy` | Draft privacy policy |
| Terms | `app/(tabs)/terms.tsx` | `/terms` | Draft terms of use |
| Licenses | `app/(tabs)/licenses.tsx` | `/licenses` | Open-source licenses |
| Paywall | `app/(tabs)/paywall.tsx` | `/paywall` | Premium packages, restore, manage, legal links |
| Profile | `app/(tabs)/profile.tsx` | `/profile` | User stats, badges, history, dietary preferences |
| Results | `app/(tabs)/results.tsx` | `/results` | Review and correct a scan, then score |
| Not Found | `app/+not-found.tsx` | `*` | 404 fallback |

---

## Known Technical Debt

Intentional shortcuts — do not "fix" without being told to.

- **Manual calorie entry:** Automated lookup can fail. The review form
  always lets the diner type calories and save. Do not block scan flow
  on automated lookup.

- **Receipt parser slot:** `lib/receiptParser.ts` defaults to
  `VisionReceiptParser`, which calls `scan-receipt` through `lib/api.ts`.
  A failed scan returns an empty receipt and a friendly message.
  `ManualReceiptParser` remains available for tests. After capture,
  results shows an editable review. Confirm writes the scored receipt.
  Until then the draft total stays 0, so crowd prices and stats skip it.
  The duplicate check runs on the corrected restaurant, city, total,
  and date immediately before that save.

- **Write rate limits:** a signed-in diner can insert 10 posts, 30
  comments, 60 likes, 30 follows, and 20 reports in an hour. Each
  accepted write is recorded, and deleting the row does not reset the
  count. The database rejects the next write. Clients cannot read the
  record. The service role is not capped. Migrations:
  `20261218110000_write_rate_limits.sql`,
  `20261229111000_content_reports.sql`.

- **City is a free-text field:** users.city is a plain string with
  no validation. Leaderboard city grouping still uses exact string
  matching. Map spots, crowd picks, and price lookups use `city_key`.

---

## What the Agent Must Never Touch

| Path | Reason |
|---|---|
| `.env` | Contains live Supabase credentials |
| `android/` | Native project — requires human review |
| `ios/` | Native project — requires human review |
| `app/_layout.tsx` auth logic | Root auth gate — changes affect all screens |
| `constants/colors.ts` heat map thresholds | Product decision — require explicit instruction |
