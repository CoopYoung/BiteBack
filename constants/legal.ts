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
    body: `${COMPANY_NAME} runs Bite Back. This draft explains what the app collects and why. It is not a finished policy.`,
  },
  {
    id: 'account',
    title: 'Account and profile',
    body: 'When you create an account we store your email, username, display name, and optional bio. You can also save dietary preferences. Other diners can see your public name, city, country, scan count, and best calories-per-dollar score. Bio, diet, premium status, time zone, and onboarding status stay private to you.',
  },
  {
    id: 'receipts',
    title: 'Receipts and photos',
    body: 'When you scan or upload a receipt we store the photo, restaurant name, city, date, totals, line items, and the calories-per-dollar score. Photos stay in private storage for your account. Crowd prices and leaderboards use scored totals, not the photo.',
  },
  {
    id: 'location',
    title: 'Location',
    body: 'Bite Back does not use GPS or device location. City and country are only what you type or pick on your profile or a receipt.',
  },
  {
    id: 'ratings',
    title: 'Ratings',
    body: 'You can rate a saved meal for taste, quality, portion, and whether you would order again, and you can add a short note. Other diners see restaurant and item summaries, not your private rating rows.',
  },
  {
    id: 'social',
    title: 'Social posts',
    body: 'If you share a score, comment, follow someone, like a post, or mark a restaurant Go or Avoid, we store that activity so the feed, diner pages, and notifications can show it. You can report or block another diner.',
  },
  {
    id: 'errors',
    title: 'Error logs',
    body: 'If the app crashes or hits an unexpected error, it may send a short report with the error message, screen name, app version, and platform. Reports are capped and are not shown to other diners.',
  },
  {
    id: 'processors',
    title: 'Receipt reading and calorie lookup',
    body: 'When receipt reading is turned on, the receipt photo is sent to the configured AI vision provider so the app can read the restaurant, items, and prices. Item names are sent to USDA FoodData Central to look up calories. You can still type or correct those values yourself.',
  },
  {
    id: 'export',
    title: 'Export and deletion',
    body: 'You can download a copy of your data from Profile with Export My Data. You can permanently delete your account from Profile with Delete Account. Deletion removes your profile, receipts, photos, and related rows.',
  },
  {
    id: 'contact',
    title: 'Contact',
    body: `Questions about this draft can go to ${CONTACT_EMAIL}. Replace that placeholder before launch.`,
  },
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    id: 'intro',
    title: 'Using Bite Back',
    body: `${COMPANY_NAME} offers Bite Back so diners can score restaurant meals by calories per dollar. This draft is not a finished agreement.`,
  },
  {
    id: 'account',
    title: 'Your account',
    body: 'You need an account to save scans, post, and appear on leaderboards. Keep your password private. You are responsible for activity on your account.',
  },
  {
    id: 'content',
    title: 'Your content',
    body: 'You keep rights to the receipts, ratings, and posts you add. You give Bite Back permission to store them and to show public scores, posts, and reviews to other diners as the product describes.',
  },
  {
    id: 'rules',
    title: 'Acceptable use',
    body: 'Do not post illegal, harassing, or misleading content. Do not try to break the app, scrape private data, or impersonate someone else. We may hide content or close an account that breaks these rules.',
  },
  {
    id: 'scores',
    title: 'Scores and crowd data',
    body: 'Calories-per-dollar scores, Bitter Scale values, and crowd prices are estimates from diner-entered or looked-up data. They are not medical, dietary, or financial advice.',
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
    title: 'What Bite Back does',
    body: 'Bite Back scores restaurant meals by calories per dollar. Scan a receipt, check the value, compare spots, and see how other diners rate a place.',
  },
  {
    id: 'draft',
    title: 'Before launch',
    body: `${COMPANY_NAME} still needs to review this About text, the privacy draft, and the terms draft. Contact: ${CONTACT_EMAIL}.`,
  },
];
