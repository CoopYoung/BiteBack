# Changelog

All notable changes to BiteBack are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Sign in with Apple and Google on the login and sign-up screens. iOS uses the native Apple button; other platforms use the Supabase OAuth PKCE flow. Profile lists the linked sign-in methods.
- Faster Bitter Scale refresh: set-based score math, dirty-city incremental rebuilds, and a full rebuild for recovery. Saved-item alerts still generate after refresh.
- EAS build profiles, App Store listing drafts, a release-time `npm run release:check`, and iOS privacy manifests. Placeholder bundle IDs stay in place until the owner picks the real ones. EAS commands pin `eas-cli@16.32.0`, and `eas init` should write the non-secret project id into `app.json`.
- On-device receipt photo checks before a paid scan: framing tips, preview with rotate and crop, retake or use-anyway, and anonymous App health counts.
- Compare can switch from two of your meals to two or three restaurants side by side, with scores, prices, shared dishes, and a short recommendation.
- Saved dishes, plus in-app alerts when a saved restaurant or dish changes rating band or typical price. Alerts need enough samples from enough diners, honor a new default-on toggle, and stay inside a cooldown and daily cap.
- Notification settings, unread badge, mark all as read, grouped alerts, 24-hour dedupe, and 90-day cleanup of read notifications.
- Release readiness: app version and build live in `app.json`, About shows version, build, and git commit, and Profile opens Privacy, Terms, About, and Open-source licenses. Draft legal text is marked for owner review. Store config check covers name, slug, scheme, icons, splash, placeholder bundle IDs, and camera/photo permission strings.
- App Review readiness: signed-out Privacy and Terms links, clearer third-party AI vision disclosure, calorie estimate notices, UGC filtering, and report actions on receipt reviews and diner posts.

### Fixed
- Use the product name BiteBack throughout the app, including the sign-in screens and share cards. Expand the privacy draft and remove the unused Android photo access permission.
- Account deletion now stops if receipt photos cannot be removed from storage. Premium scan-limit copy no longer points at checkout that is not in this build.

## [1.0.0] - 2026-12-29

### Added
- #64 Monthly food budget and owner-only insights: spend versus budget, pace, savings against the city median, and top meals.
- #63 First-run onboarding, shared empty states, and list skeletons.
- #62 Go/Avoid restaurant verdicts, friends' picks, and same-city follower alerts.
- #61 City and country leaderboards for diners and restaurants.
- #59 Weekly Bitter Scale trends, Discover lists, city search, and a Top 5 share card.
- #58 Offline receipt queue with retry, pending-sync history, and idempotent saves.
- #57 Bitter Scale scores for restaurants and menu items.
- #56 Meal ratings for taste, quality, portion, and would-order-again.
- #55 Production resilience: error boundaries, offline banner, read retries, and crash reports.
- #54 Local calendar day for streaks, duplicates, and week in review, using the diner's time zone.
- #53 Content reports, auto-hide, moderator queue, and blocking.
- #52 Receipt review before save, including date, tax, tip, and line-item corrections.
- #51 Duplicate receipt warning before a second save.
- #49 Paged history, feed, reviews, and notifications, plus server-side review summaries.
- #48 One restaurant and city key, city-paged map spots, and query indexes.
- #47 Follow-ups for write rate limits, notification cleanup, locked premium, crowd picks, and private profile columns.

### Fixed
- #50 Removed the failing Node 20 Test workflow and stubbed `navigator` in share-image tests.
- #60 Tightened RLS grants, text caps, and CI schema checks.

### Security
- Private profile fields stay off public reads. Hidden content and blocked authors stay out of public lists.
