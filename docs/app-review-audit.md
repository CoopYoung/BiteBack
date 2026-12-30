# App Store Review Guidelines audit (Q34)

Audit date: 2026-12-30. Guidelines fetched from
https://developer.apple.com/app-store/review/guidelines/ (Last Updated: October 16, 2026).

This pass fixes code-level review risks. It does not edit EAS config, store
metadata, privacy manifests, reviewer demo-account docs, or RevenueCat paywall
work owned by parallel agents.

Status values: **pass**, **fixed**, **needs owner**, **belongs to other PR**.

| Guideline | Status | Evidence | Files |
|---|---|---|---|
| 1.2 Filter objectionable UGC | fixed | Posts, comments, reviews, verdict notes, display names, custom item tags, and user-entered restaurant names are rejected when they contain blocked threats or slurs as whole words or phrases. Innocent text such as "skill yourself" is allowed. Demo and live writes go through `lib/api.ts`. A SECURITY DEFINER trigger repeats the check in Postgres. Email-derived profile names that would fail the filter fall back to `diner-<short id>`. | [lib/contentFilter.ts](../lib/contentFilter.ts), [lib/api/social.ts](../lib/api/social.ts), [lib/api/reviews.ts](../lib/api/reviews.ts), [lib/api/verdicts.ts](../lib/api/verdicts.ts), [lib/api/account.ts](../lib/api/account.ts), [lib/api/tags.ts](../lib/api/tags.ts), [lib/api/receipts.ts](../lib/api/receipts.ts), [contexts/AuthContext.tsx](../contexts/AuthContext.tsx), [supabase/migrations/20261230160000_ugc_content_filter.sql](../supabase/migrations/20261230160000_ugc_content_filter.sql) |
| 1.2 Report offensive content | fixed | Report already existed on home posts, comments, restaurant-page reviews, and diner profiles. Results-page reviews and diner-page posts now have Report as well. Verdicts are posts, so reporting a shared Go/Avoid post covers them. Three distinct reports hide the target. Moderators have a review queue, action log, and appeals. | [app/(tabs)/index.tsx](../app/(tabs)/index.tsx), [app/(tabs)/results.tsx](../app/(tabs)/results.tsx), [app/(tabs)/restaurant.tsx](../app/(tabs)/restaurant.tsx), [app/(tabs)/diner.tsx](../app/(tabs)/diner.tsx), [app/(tabs)/moderation.tsx](../app/(tabs)/moderation.tsx) |
| 1.2 Block abusive users | fixed | Review authors on restaurant and results pages open that diner's profile. The diner page can block and unblock. Blocks hide that diner's posts, comments, reviews, and notifications. | [components/RestaurantReviews.tsx](../components/RestaurantReviews.tsx), [app/(tabs)/restaurant.tsx](../app/(tabs)/restaurant.tsx), [app/(tabs)/results.tsx](../app/(tabs)/results.tsx), [app/(tabs)/diner.tsx](../app/(tabs)/diner.tsx), [lib/api/moderation.ts](../lib/api/moderation.ts) |
| 1.2 / 1.5 Published contact info | needs owner | Privacy, Terms, and About still use `[Company name]` and `[contact email]`. Owner must replace those placeholders and publish a support URL in App Store Connect. | [constants/legal.ts](../constants/legal.ts) |
| 1.4 / nutrition claims | fixed | Terms already said scores are estimates. Results, restaurant, dish, and About now say calorie counts are estimates and not medical or dietary advice. | [components/CalorieEstimateNotice.tsx](../components/CalorieEstimateNotice.tsx), [lib/calorieSource.ts](../lib/calorieSource.ts), [lib/scoreCopy.ts](../lib/scoreCopy.ts), [constants/legal.ts](../constants/legal.ts) |
| 2.1 Completeness | needs owner | Demo banner appears only in demo mode. Legal screens still show "Draft - owner must review before launch". Placeholder bundle IDs remain `com.example.biteback`. No lorem ipsum or debug UI found. | [components/DemoBanner.tsx](../components/DemoBanner.tsx), [constants/legal.ts](../constants/legal.ts), [app.json](../app.json) |
| 2.1 Offline and error states | pass | Screens already expose loading, error, retry, and empty states. Root and per-tab error boundaries remain in place. Unreadable offline cache JSON no longer throws. | [lib/api/cache.ts](../lib/api/cache.ts), [components/ErrorBoundary.tsx](../components/ErrorBoundary.tsx) |
| 2.3 Accurate metadata | belongs to other PR | Store listing, screenshots, privacy nutrition labels, and reviewer notes are owned by the EAS/store-metadata agent. In-app copy now matches scan, USDA, and estimate behavior. | [RELEASING.md](../RELEASING.md) |
| 3.1 Payments / premium copy | fixed | Removed "Go premium for more scans", "Premium checkout is not available yet", and "or go premium for more". Profile still shows Free plan or Premium. Paywall and subscription terms belong to the RevenueCat agent. No remaining copy points diners to an external purchase. | [app/(tabs)/scan.tsx](../app/(tabs)/scan.tsx), [app/(tabs)/results.tsx](../app/(tabs)/results.tsx), [app/(tabs)/profile.tsx](../app/(tabs)/profile.tsx), [lib/scanLogic/scanErrors.ts](../lib/scanLogic/scanErrors.ts) |
| 4.0 / 2.4.1 iPad | pass | Q33 set `supportsTablet` to false, so iPad is no longer a store target. 1024x1366 web screenshots still show usable login, home, scan, leaderboard, profile, and results. Wide layouts cap content at 768px. Auth forms cap at 480px. | [app.json](../app.json), [app/(tabs)/_layout.tsx](../app/(tabs)/_layout.tsx), [docs/screenshots/q34/after/09-ipad-home.png](screenshots/q34/after/09-ipad-home.png) |
| 4.8 Login services | pass | Sign-in is email and password only. Sign in with Apple is required only if third-party logins are added later. | [app/(auth)/index.tsx](../app/(auth)/index.tsx), [contexts/AuthContext.tsx](../contexts/AuthContext.tsx) |
| 5.1.1 Privacy policy in app | fixed | Privacy and Terms are reachable from Profile after sign-in and from Login/Sign up before an account exists. | [app/(auth)/privacy.tsx](../app/(auth)/privacy.tsx), [app/(auth)/terms.tsx](../app/(auth)/terms.tsx), [components/AuthLegalLinks.tsx](../components/AuthLegalLinks.tsx) |
| 5.1.1 Account deletion | fixed | Delete Account stays on Profile. Deletion now fails if receipt photos cannot be removed from Storage, instead of deleting the account and leaving files behind. Integration coverage already checks that account deletion removes the photo folder. | [lib/api/account.ts](../lib/api/account.ts), [lib/receiptImageStore.ts](../lib/receiptImageStore.ts), [integration/storage-rls.test.ts](../integration/storage-rls.test.ts) |
| 5.1.1 Permission prompts | pass | Camera permission is requested only after Allow camera. Gallery uses the system picker. Purpose strings describe receipt scanning and photo picking. No GPS, microphone, or unused prompts. | [app.json](../app.json), [app/(tabs)/scan.tsx](../app/(tabs)/scan.tsx) |
| 5.1.1 Sign-up not required for browse | needs owner | Discover restaurant lists and leaderboards already have anon-readable RPCs, but the auth gate sends signed-out users to Login. Opening guest browse would need a public route group, guest-safe screens, and more anon grants. That is larger than this pass. Scanning, posting, and saving still need an account. | [app/_layout.tsx](../app/_layout.tsx) |
| 5.1.1 Data minimization | pass | Bio, diet, budget, and receipt photos stay private. Public surfaces are display name, city, scores, posts, and reviews. | [SECURITY.md](../SECURITY.md), [constants/legal.ts](../constants/legal.ts) |
| 5.1.2 Third-party AI disclosure | fixed | Privacy text now says receipt photos go to a third-party AI vision service, with a backup provider if needed. Scan and photo preview repeat that disclosure and keep manual entry available. USDA item-name lookup remains disclosed. Placeholders stay for the owner. | [constants/legal.ts](../constants/legal.ts), [app/(tabs)/scan.tsx](../app/(tabs)/scan.tsx), [components/ScanPhotoPreview.tsx](../components/ScanPhotoPreview.tsx) |
| 5.1.2 / 5.1.5 Location | fixed | App still does not request GPS. Privacy now also says stored restaurant coordinates may be kept when a receipt or saved record already has them, so the map can place the restaurant. | [constants/legal.ts](../constants/legal.ts) |
| Accessibility basics | fixed | Login fields and Sign in have VoiceOver labels. Scan capture, gallery, and flip have labels. Existing 44pt targets and Dynamic Type defaults remain. | [app/(auth)/index.tsx](../app/(auth)/index.tsx), [app/(tabs)/scan.tsx](../app/(tabs)/scan.tsx) |
| Crash risks | fixed | Offline cache `JSON.parse` is guarded. Login and signup no longer use `any` in catch blocks. | [lib/api/cache.ts](../lib/api/cache.ts), [app/(auth)/index.tsx](../app/(auth)/index.tsx), [app/(auth)/signup.tsx](../app/(auth)/signup.tsx) |
| EAS, privacy manifest, store listing, reviewer account | belongs to other PR | Left untouched as requested. | n/a |
| RevenueCat paywall and webhook | belongs to other PR | Left untouched as requested. | n/a |

## Owner checklist before submission

1. Replace `[Company name]` and `[contact email]`.
2. Remove the draft legal banner after legal review.
3. Replace placeholder bundle IDs.
4. Host a public privacy-policy URL for App Store Connect.
5. Provide a reviewer demo account or keep demo mode documented for review.
6. Finish EAS, privacy manifest, screenshots, and RevenueCat in the parallel PRs.
7. Apply `20261230160000_ugc_content_filter.sql` on the hosted project.

## Screenshots

Before and after captures for visible copy changes live in
[docs/screenshots/q34/](screenshots/q34/).
