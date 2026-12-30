import { SCORE_EXPLANATION, SCORE_EXPLANATION_TITLE } from '@/lib/scoreCopy';

export const DRAFT_NOTICE = 'Draft - owner must review before launch';

export const COMPANY_NAME = '[Company name]';
export const CONTACT_EMAIL = '[contact email]';

export interface LegalSection {
  id: string;
  title: string;
  body: string;
}

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    id: 'intro',
    title: 'Who this covers',
    body: `${COMPANY_NAME} runs BiteBack. This draft explains what the app collects and why. It is not a finished policy.`,
  },
  {
    id: 'account',
    title: 'Account and profile',
    body: 'When you create an account we store your email, username, and display name. You can add a bio, dietary preferences and allergies, a city, and a country. We also store your device time zone, badges, scan counts, score stats, premium status, and whether you finished onboarding. Other people, including people who are not signed in, can see your username, display name, city, country, scan count, best calories-per-dollar score, leaderboard rank, and badges. Your bio, dietary preferences and allergies, premium status, time zone, and onboarding status are private to you.',
  },
  {
    id: 'receipts',
    title: 'Receipts and photos',
    body: 'When you save a receipt, whether you scan it, upload a photo, or type it in, we store the restaurant name, city, country, date, prices, totals, line items, calories and nutrition values, scores, any text from the receipt, and a photo fingerprint used to find duplicates. Your receipts and their photos are private to your account. Items, prices, and scores from saved receipts contribute to shared price histories and restaurant scores. If you save a receipt while offline, the app keeps the receipt and photo on your device until it syncs.',
  },
  {
    id: 'location',
    title: 'Location',
    body: 'If you choose Near me on Discover or open the Map, BiteBack asks for foreground location while the app is open. It does not use background location. The precise fix stays on your device. Nearby search sends a rounded point, about 1 km, to find restaurants. BiteBack does not store that precise location on the server or in logs. On this device the app may keep the city name from reverse geocoding so Discover and leaderboards can preselect it. You can change the city on Profile. We also store the city you type and the country you choose on your profile, and the city you enter on a receipt or review. Each receipt gets the country saved on your profile. If location is already allowed when you save a receipt, BiteBack stores a rounded point, about 1 km, on that private receipt so the restaurant can appear as a map pin. Other signed-in diners see a rounded restaurant pin only after at least three distinct diners have saved receipts for that restaurant near the same location. They do not see your receipt. Deleting your receipt or account removes its contribution to the pin.',
  },
  {
    id: 'ratings',
    title: 'Ratings',
    body: 'You can rate a saved meal or its items for taste, quality, portion, and whether you would order again, and you can add a short note. Other diners see restaurant and item summaries, not your individual meal ratings or their notes. Restaurant reviews you publish are public and include your display name. You can also tag menu items and vote on item tags.',
  },
  {
    id: 'budget',
    title: 'Monthly budget',
    body: 'If you set an optional monthly food budget, we store that amount. The app uses it with your receipts to calculate your spending and monthly insights. Only you can read your budget and your monthly insights, and you can remove the budget at any time.',
  },
  {
    id: 'social',
    title: 'Social posts and verdicts',
    body: 'If you share a score or mark a restaurant Go or Avoid, we store the post, any caption or note, and the shared score or restaurant details. Your posts and comments are public. A Go verdict can send an in-app notification to followers in the same city. We also store likes, follows, in-app notifications, notification settings, favorite restaurants, saved dishes, content reports, and blocked diners. You can turn likes, comments, follows, friends\' Go verdicts, score or restaurant trend changes, saved restaurant and dish changes, and budget reminders on or off. A disabled category is not stored. Moderation and account security notices are always delivered. Read notifications older than 90 days are deleted.',
  },
  {
    id: 'leaderboards',
    title: 'Leaderboards',
    body: 'Weekly and all-time leaderboards show diners globally and by country or city. A diner entry shows your rank, display name, city, country, scan count, and score. Leaderboard data can be read by people who are signed in and by people who are not. Diners can open your public profile from the leaderboard.',
  },
  {
    id: 'errors',
    title: 'Error logs',
    body: 'If the app crashes or hits an unexpected error, it may send a report with the error message, a stack trace that shows where the error happened, the screen name, app version, and platform. This can happen whether or not you are signed in. If you are signed in, the report is linked to your account. Reports are rate limited and are not shown to other diners.',
  },
  {
    id: 'processors',
    title: 'Storage, receipt reading, and calorie lookup',
    body: 'BiteBack uses Supabase to store account data, receipts, and photos. When you scan a receipt photo, BiteBack sends that photo to a third-party AI vision service, and to a backup AI vision service if the first one cannot read it, so the service can extract the restaurant, items, and prices. That photo is processed to read the receipt. It is not used to identify you. Calorie lookup sends item names to USDA FoodData Central. The built-in food list is used when that lookup has no match. You can type or correct the values yourself, including entering a receipt by hand without sending a photo.',
  },
  {
    id: 'export',
    title: 'Export and deletion',
    body: 'You can download a copy of your account data from Profile with Export my data. The file includes your profile, including private fields such as bio, dietary preferences, premium status, time zone, and onboarding status, plus your receipts and line items, meal ratings, reviews, favorites, tag votes, posts, comments, likes, follows, notification settings, budget, and moderation notices and appeals about your own content. Other diners appear only as a public display name and id. On a phone the app shares a JSON file and a receipts CSV. On the web it downloads those files. Exports are limited to 3 per day. You can permanently delete your account from Profile with Delete Account. Deletion removes your account, profile, receipts, ratings, budget, posts, notification settings, and related rows, and removes your receipt photos from storage. Shared price histories can remain. Your error reports can also remain after deletion, but they are no longer linked to your account.',
  },
  {
    id: 'contact',
    title: 'Contact',
    body: `Questions about this draft can go to ${CONTACT_EMAIL}.`,
  },
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    id: 'intro',
    title: 'Using BiteBack',
    body: `${COMPANY_NAME} offers BiteBack so diners can score restaurant meals by calories per dollar. This draft is not a finished agreement.`,
  },
  {
    id: 'account',
    title: 'Your account',
    body: 'You need an account to save scans, post, and appear on leaderboards. Keep your password private. You are responsible for activity on your account.',
  },
  {
    id: 'content',
    title: 'Your content',
    body: 'You keep rights to the receipts, ratings, and posts you add. You give BiteBack permission to store them and to show public scores, posts, and reviews to other diners as the product describes.',
  },
  {
    id: 'rules',
    title: 'Acceptable use',
    body: 'Do not post illegal, harassing, or misleading content. Do not try to break the app, scrape private data, or impersonate someone else. We may hide content or close an account that breaks these rules.',
  },
  {
    id: 'scores',
    title: 'Scores and crowd data',
    body: 'Calories-per-dollar scores, restaurant scores, calorie counts, and crowd prices are estimates from diner-entered or looked-up data. They are not medical, dietary, or financial advice. Check with a qualified professional before making health decisions.',
  },
  {
    id: 'deletion',
    title: 'Ending your account',
    body: 'You can export your data or delete your account from Profile at any time. After deletion we remove your account data as described in the privacy draft.',
  },
  {
    id: 'contact',
    title: 'Contact',
    body: `Questions about these draft terms can go to ${CONTACT_EMAIL}.`,
  },
];

export const ABOUT_SECTIONS: LegalSection[] = [
  {
    id: 'what',
    title: 'What BiteBack does',
    body: 'BiteBack scores restaurant meals by calories per dollar. Scan a receipt, check the value, compare spots, and see how other diners rate a place.',
  },
  {
    id: 'score',
    title: SCORE_EXPLANATION_TITLE,
    body: SCORE_EXPLANATION,
  },
  {
    id: 'draft',
    title: 'Before launch',
    body: `${COMPANY_NAME} still needs to review this About text, the privacy draft, and the terms draft. Contact: ${CONTACT_EMAIL}.`,
  },
];
