# App Privacy answers (draft)

These answers follow what BiteBack actually stores. The owner must still
complete the App Store Connect questionnaire. This file is not a substitute
for that form.

Tracking: **No**. The app does not track diners across other companies'
apps or websites. `NSPrivacyTracking` is false.

## Data linked to the diner

| Apple category | Collected | Purpose | Notes |
|---|---|---|---|
| Contact Info · Email Address | Yes | App Functionality | Account sign-in |
| Contact Info · Name | Yes | App Functionality | Username and display name |
| Health & Fitness · Health | Yes | App Functionality | Optional dietary preferences and allergies |
| Financial Info · Other Financial Info | Yes | App Functionality | Receipt totals, monthly budget, spend insights |
| Location · Coarse Location | Yes | App Functionality | The app stores the city and country the diner enters on the profile and receipts. That is not GPS today. |
| Location · Precise Location | No | — | The current build does not read device GPS. Map pins use receipt coordinates already stored. If a later build adds live location, declare Precise Location and request permission before that build ships. |
| Contacts | No | — | |
| User Content · Photos or Videos | Yes | App Functionality | Receipt photos, private to the account |
| User Content · Other User Content | Yes | App Functionality | Receipts, ratings, reviews, posts, comments, verdicts |
| Browsing History | No | — | |
| Search History | No | — | In-app search is not stored as a history |
| Identifiers · User ID | Yes | App Functionality | Supabase auth user id |
| Identifiers · Device ID | No | — | The app does not collect an advertising identifier |
| Purchases · Purchase History | No | — | Premium checkout is not in this build |
| Usage Data · Product Interaction | No | — | No analytics SDK |
| Usage Data · Advertising Data | No | — | |
| Diagnostics · Crash Data | Yes | App Functionality | `app_errors` crash reports |
| Diagnostics · Performance Data | No | — | |
| Diagnostics · Other Diagnostic Data | Yes | App Functionality | Error message, screen, app version, platform |
| Sensitive Info | Yes | App Functionality | Optional allergy list on the private profile |
| Other Data · Other Data Types | Yes | App Functionality | Time zone, onboarding status, notification settings |

## Data not linked / used for tracking

None of the rows above are used for tracking. Crash reports can be sent
while signed out; those rows are not linked to an account.

## Third parties

- Supabase stores account data, receipts, and photos.
- Receipt reading sends the photo to the configured AI vision provider.
- Calorie lookup sends item names to USDA FoodData Central.
- Google Maps may process map tiles on native maps. The current build
  does not request device location permission. A later live-location
  feature would need a new privacy answer and permission strings.

## Account deletion

Profile → Delete Account. Review notes describe the same path.
