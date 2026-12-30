import {
  AppNotification,
  AppealTarget,
  Badge,
  ContentAppeal,
  ContentReport,
  ContentReportReason,
  ContentReportTarget,
  DinerProfile,
  ModerationAction,
  ModerationActionKind,
  ModerationActionTarget,
  NotificationKind,
  NotificationPreferences,
  OpenAppealGroup,
  ItemMedian,
  LeaderboardEntry,
  RestaurantLeaderboardEntry,
  ScopedDinerLeaderboard,
  LineItem,
  ItemTag,
  ItemTagTally,
  ItemTagVote,
  OpenReportGroup,
  OpenScoreFlag,
  OpsHealth,
  OpsHealthPeriod,
  Post,
  PostComment,
  DuplicateReceiptQuery,
  PossibleDuplicateReceipt,
  Receipt,
  DishFavorite,
  RestaurantFavorite,
  RestaurantReview,
  User,
  UserDataExport,
} from '@/types';
import {
  FRIENDS_PICKS_DAYS,
  GO_VERDICT_NOTIFY_FANOUT,
  isVerdictKind,
  tallyVerdicts,
  verdictNote,
  type FriendsGoPick,
  type RestaurantVerdict,
  type VerdictKind,
  type VerdictTally,
} from '@/lib/verdicts';
import { commentBody } from '@/lib/comments';
import { CAPTION_MAX, CITY_MAX, DISPLAY_NAME_MAX, ITEM_NAME_MAX, RESTAURANT_NAME_MAX, USERNAME_MAX, clipText } from '@/lib/textLimits';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { haversineKm } from '@/lib/location';
import { normalizeCountryCode } from '@/lib/countries';
import {
  dinerMatchesScope,
  inUtcWeek,
  rankByScoreThenId,
  restaurantMatchesScope,
  restaurantQualifies,
  type LeaderboardPeriod,
  type LeaderboardScope,
} from '@/lib/leaderboardScope';
import { bitterConfidence } from '@/lib/bitterScale';
import { DRAFT_RESTAURANT_NAME } from '@/lib/drafts';
import {
  defaultNotificationPreferences,
  notificationKindEnabled,
  isModerationNotice,
} from '@/lib/notifications';
import { historySort, sortHistoryReceipts } from '@/lib/historySort';
import { normalizeReceiptSearch } from '@/lib/receiptSearch';
import { calculateValueScore } from '@/lib/utils';
import { currentStreak } from '@/lib/streak';
import { deviceTimeZone, localDay } from '@/lib/localDay';
import { summarizeWeek, type WeekInReview } from '@/lib/week';
import {
  currentLocalMonth,
  isValidMonthlyBudget,
  monthStart,
  summarizeMonthlyInsights,
  type MonthlyInsights,
} from '@/lib/insights';
import {
  appealDecisionCopy,
  hiddenNoticeCopy,
  isHidden,
} from '@/lib/moderation';
import type { ParsedReceipt } from '@/lib/receiptParser';
import { scanFallbackMessage } from '@/lib/scanLogic/scanErrors';
import {
  isAfterHistory,
  isAfterTimeId,
  type HistoryCursor,
  type TimeIdCursor,
} from '@/lib/paging';
import { emptyReviewSummary, summarizeReviews, type ReviewSummary } from '@/lib/reviews';
import {
  itemKey,
  summarizeMealRatings,
  type ItemRatingSummary,
  type MealRating,
  type RatingSummary,
} from '@/lib/ratings';
import { computeBitterScoreTables } from '@/lib/bitterCompute';
import { bitterReceiptWeight } from '@/lib/bitterWeights';
import {
  DAILY_RATING_LIMIT_MESSAGE,
  DAILY_VERDICT_LIMIT_MESSAGE,
  SCORE_RATING_DAILY_CAP,
  SCORE_RATING_WEEKLY_RESTAURANT_CAP,
  SCORE_VERDICT_DAILY_CAP,
  SCORE_VERDICT_WEEKLY_RESTAURANT_CAP,
  WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE,
  WEEKLY_RESTAURANT_VERDICT_LIMIT_MESSAGE,
} from '@/lib/scoreLimits';
import type { BitterScore } from '@/lib/bitterScale';
import {
  DISCOVER_SEARCH_PAGE_SIZE,
  buildDiscoverLists,
  sparklineFromSnapshots,
  sparklineWeekStarts,
  utcWeekStart,
  type BitterWeekSnapshot,
  type DiscoverCity,
  type DiscoverListKind,
  type DiscoverRestaurant,
} from '@/lib/discover';
import {
  COMPARE_SHARED_DISH_LIMIT,
  compareRestaurantId,
  type CompareRestaurantRef,
  type ComparedDishSpot,
  type ComparedRestaurant,
  type ComparedSharedDish,
  type RestaurantCompareResult,
} from '@/lib/compareRestaurants';
import {
  cityProgressFromCounts,
  clipEditorNote,
  rankFallbackCities,
  type CityProgress,
  type EditorPick,
} from '@/lib/coldStart';
import {
  DISH_SEARCH_MIN_SAMPLES,
  aggregateDishSearchHits,
  dietUsesVegetarianTags,
  pageDishSearchHits,
  type DishSearchCursor,
  type DishSearchFilters,
  type DishSearchHit,
  type DishSearchSample,
} from '@/lib/dishSearch';
import { BITTER_USER_RECEIPT_CAP } from '@/lib/bitterWeights';
import {
  aggregateDishDetail,
  dishNamesClose,
  type DishBitterWeek,
  type DishDetail,
  type DishDetailRating,
  type DishDetailSample,
  type DishDetailTagVote,
  type DishSimilarHit,
} from '@/lib/dishDetail';

/**
 * Local sample session for the MVP.
 * Active only when EXPO_PUBLIC_DEMO=1. Jest leaves that unset so mocked
 * Supabase calls still run.
 */
export function isDemoMode(): boolean {
  return process.env.EXPO_PUBLIC_DEMO === '1';
}

export const DEMO_USER_ID = 'demo-user';

const SEEDED_AT = '2026-12-01T18:00:00.000Z';

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

interface DemoLike {
  userId: string;
  postId: string;
}

interface DemoComment {
  id: string;
  postId: string;
  userId: string;
  body: string;
  displayName: string;
  createdAt: string;
  hiddenAt: string | null;
}

interface DemoReport {
  id: string;
  reporterId: string;
  targetType: ContentReportTarget;
  targetId: string;
  reason: ContentReportReason;
  note: string | null;
  status: ContentReport['status'];
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface DemoBlock {
  blockerId: string;
  blockedId: string;
  createdAt: string;
}

interface DemoNotification {
  id: string;
  userId: string;
  actorId: string | null;
  kind: NotificationKind;
  postId: string | null;
  createdAt: string;
  readAt: string | null;
  restaurantName?: string | null;
  city?: string | null;
  itemName?: string | null;
  body?: string | null;
  targetType?: ContentReportTarget | null;
  targetId?: string | null;
  reason?: ContentReportReason | null;
}

interface DemoAppeal {
  id: string;
  authorId: string;
  targetType: AppealTarget;
  targetId: string;
  reason: string;
  status: ContentAppeal['status'];
  decisionNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface DemoModerationAction {
  id: string;
  actorId: string | null;
  action: ModerationActionKind;
  targetType: ModerationActionTarget;
  targetId: string;
  reason: string | null;
  createdAt: string;
  automatic: boolean;
  actorDeleted: boolean;
}

interface DemoFollow {
  followerId: string;
  followingId: string;
  createdAt: string;
}

interface DemoFavorite extends RestaurantFavorite {
  userId: string;
}

interface DemoDishFavorite extends DishFavorite {
  userId: string;
}

interface DemoReview extends RestaurantReview {}

interface DemoState {
  user: User;
  others: User[];
  receipts: Receipt[];
  lineItems: LineItem[];
  posts: Post[];
  likes: DemoLike[];
  comments: DemoComment[];
  follows: DemoFollow[];
  notifications: DemoNotification[];
  notificationPreferences: NotificationPreferences;
  /** actor|kind|target -> last notify time, for the 24-hour dedupe. */
  notificationDedupe: Map<string, number>;
  /** (follower, verdict post) pairs already alerted, so a Go alerts once. */
  goVerdictNotices: Set<string>;
  favorites: DemoFavorite[];
  dishFavorites: DemoDishFavorite[];
  reviews: DemoReview[];
  reports: DemoReport[];
  blocks: DemoBlock[];
  appeals: DemoAppeal[];
  moderationActions: DemoModerationAction[];
  noticeState: Record<string, 'content_hidden' | 'content_unhidden'>;
  ratings: MealRating[];
  scoreWrites: Array<{ userId: string; kind: 'rating' | 'verdict'; restaurantKey: string; createdAt: string }>;
  scoreFlags: Array<OpenScoreFlag & { status: 'pending' | 'cleared' | 'confirmed' }>;
  itemTags: ItemTag[];
  itemTagTallies: ItemTagTally[];
  itemTagVotes: ItemTagVote[];
  isModerator: boolean;
  badges: Badge[];
  medians: ItemMedian[];
  monthlyBudget: number | null;
  exportEvents: number[];
  precheck: { pass: number; warn: number; override: number; retake: number };
  editorPicks: Array<{
    id: string;
    city: string;
    cityKey: string;
    country: string;
    restaurantName: string;
    note: string;
  }>;
  seq: number;
}

function sampleUser(): User {
  return {
    id: DEMO_USER_ID,
    username: 'ada',
    display_name: 'Ada (sample)',
    city: 'Austin',
    country: 'US',
    total_scans: 2,
    best_value_score: 180,
    leaderboard_rank: 1,
    is_premium: false,
    time_zone: deviceTimeZone(),
    onboarded_at: null,
    created_at: SEEDED_AT,
  };
}

const DISCOVER_DINER_IDS = [
  'demo-lee',
  'demo-pat',
  'demo-kim',
  'demo-jo',
  'demo-max',
  'demo-nina',
] as const;

interface DiscoverSeedSpot {
  restaurant: string;
  city: string;
  caloriesPerDollar: number;
  taste: number;
  count: number;
  latitude: number;
  longitude: number;
}

const DISCOVER_SEED_SPOTS: DiscoverSeedSpot[] = [
  { restaurant: 'Crowd Kitchen (sample)', city: 'Austin', caloriesPerDollar: 190, taste: 5, count: 6, latitude: 30.2672, longitude: -97.7431 },
  { restaurant: 'Quiet Gem (sample)', city: 'Austin', caloriesPerDollar: 175, taste: 5, count: 3, latitude: 30.2711, longitude: -97.7494 },
  { restaurant: 'Fading Tacos (sample)', city: 'Austin', caloriesPerDollar: 55, taste: 2, count: 6, latitude: 30.262, longitude: -97.738 },
  { restaurant: 'Grease Trap (sample)', city: 'Austin', caloriesPerDollar: 18, taste: 1, count: 6, latitude: 30.259, longitude: -97.751 },
  { restaurant: 'Windy Tacos (sample)', city: 'Chicago', caloriesPerDollar: 160, taste: 4, count: 6, latitude: 41.8781, longitude: -87.6298 },
  { restaurant: 'Deep Dish Avoid (sample)', city: 'Chicago', caloriesPerDollar: 22, taste: 1, count: 6, latitude: 41.89, longitude: -87.63 },
  { restaurant: 'Spud Kitchen (sample)', city: 'Boise', caloriesPerDollar: 140, taste: 4, count: 1, latitude: 43.615, longitude: -116.2023 },
];

function discoverDiners(): User[] {
  return DISCOVER_DINER_IDS.map((id, index) => ({
    id,
    username: id.replace('demo-', ''),
    display_name: `${id.replace('demo-', '')} (sample)`,
    city: index < 4 ? 'Austin' : index === 4 ? 'Chicago' : 'Boise',
    country: 'US',
    total_scans: 6,
    best_value_score: 10,
    leaderboard_rank: 10 + index,
    is_premium: false,
    created_at: SEEDED_AT,
  }));
}

interface DemoDishSeed {
  restaurant: string;
  city: string;
  item: string;
  price: number;
  calories: number;
  copies: number;
  daysAgoStart: number;
  caloriesPerDollar: number;
}

const DEMO_DISH_SEEDS: DemoDishSeed[] = [
  { restaurant: 'Crowd Kitchen (sample)', city: 'Austin', item: 'Chicken burrito (sample)', price: 8.5, calories: 920, copies: 6, daysAgoStart: 40, caloriesPerDollar: 190 },
  { restaurant: 'Quiet Gem (sample)', city: 'Austin', item: 'Chicken burrito (sample)', price: 7.25, calories: 880, copies: 3, daysAgoStart: 40, caloriesPerDollar: 175 },
  { restaurant: 'Fading Tacos (sample)', city: 'Austin', item: 'Chicken burrito (sample)', price: 9.75, calories: 640, copies: 6, daysAgoStart: 40, caloriesPerDollar: 55 },
  { restaurant: 'Grease Trap (sample)', city: 'Austin', item: 'Chicken burrito (sample)', price: 11.5, calories: 510, copies: 6, daysAgoStart: 40, caloriesPerDollar: 18 },
  { restaurant: 'Crowd Kitchen (sample)', city: 'Austin', item: 'Veggie bowl (sample)', price: 9.0, calories: 710, copies: 6, daysAgoStart: 40, caloriesPerDollar: 190 },
  { restaurant: 'Quiet Gem (sample)', city: 'Austin', item: 'One-off taco (sample)', price: 4.0, calories: 300, copies: 1, daysAgoStart: 40, caloriesPerDollar: 175 },
  { restaurant: 'Windy Tacos (sample)', city: 'Chicago', item: 'Chicken burrito (sample)', price: 8.0, calories: 860, copies: 6, daysAgoStart: 40, caloriesPerDollar: 160 },
  { restaurant: 'Spud Kitchen (sample)', city: 'Boise', item: 'Potato bowl (sample)', price: 9.5, calories: 780, copies: 1, daysAgoStart: 2, caloriesPerDollar: 140 },
];

function discoverDishItems(): LineItem[] {
  const rows: LineItem[] = [];
  for (const dish of DEMO_DISH_SEEDS) {
    for (let index = 0; index < dish.copies; index += 1) {
      rows.push({
        id: `demo-dish-${restaurantKey(dish.restaurant)}-${itemKey(dish.item)}-${index}`,
        receipt_id: `demo-discover-${restaurantKey(dish.restaurant)}-${index}`,
        item_name: dish.item,
        price: dish.price + (index % 3) * 0.25,
        quantity: 1,
        calories: dish.calories,
      });
    }
  }
  return rows;
}

function discoverReceipts(): Receipt[] {
  const rows: Receipt[] = [];
  for (const spot of DISCOVER_SEED_SPOTS) {
    for (let index = 0; index < spot.count; index += 1) {
      const userId = DISCOVER_DINER_IDS[index % DISCOVER_DINER_IDS.length];
      const total = 10;
      rows.push({
        id: `demo-discover-${restaurantKey(spot.restaurant)}-${index}`,
        user_id: userId,
        restaurant_name: spot.restaurant,
        location_city: spot.city,
        location_lat: spot.latitude,
        location_lng: spot.longitude,
        country: 'US',
        subtotal: 9,
        tax: 1,
        total,
        total_calories: Math.round(spot.caloriesPerDollar * total),
        calories_per_dollar: spot.caloriesPerDollar,
        value_score: spot.caloriesPerDollar,
        created_at: daysAgo(40 + index),
        score_backed: true,
      });
    }
  }
  return rows;
}

function discoverRatings(): MealRating[] {
  const rows: MealRating[] = [];
  for (const spot of DISCOVER_SEED_SPOTS) {
    for (let index = 0; index < spot.count; index += 1) {
      const userId = DISCOVER_DINER_IDS[index % DISCOVER_DINER_IDS.length];
      rows.push({
        id: `demo-discover-rate-${restaurantKey(spot.restaurant)}-${index}`,
        user_id: userId,
        receipt_id: `demo-discover-${restaurantKey(spot.restaurant)}-${index}`,
        line_item_id: null,
        restaurant_key: restaurantKey(spot.restaurant),
        city_key: cityKey(spot.city),
        item_key: null,
        taste: spot.taste,
        quality: spot.taste,
        portion: spot.taste,
        would_order_again: spot.taste >= 4,
        note: null,
        created_at: daysAgo(40 + index),
        updated_at: daysAgo(3 + index),
      });
    }
  }
  return rows;
}

function discoverItemRatings(): MealRating[] {
  const rows: MealRating[] = [];
  for (const dish of DEMO_DISH_SEEDS) {
    for (let index = 0; index < dish.copies; index += 1) {
      const userId = DISCOVER_DINER_IDS[index % DISCOVER_DINER_IDS.length];
      const taste = dish.caloriesPerDollar >= 150 ? 5 : dish.caloriesPerDollar >= 50 ? 3 : 2;
      rows.push({
        id: `demo-dish-rate-${restaurantKey(dish.restaurant)}-${itemKey(dish.item)}-${index}`,
        user_id: userId,
        receipt_id: `demo-discover-${restaurantKey(dish.restaurant)}-${index}`,
        line_item_id: `demo-dish-${restaurantKey(dish.restaurant)}-${itemKey(dish.item)}-${index}`,
        restaurant_key: restaurantKey(dish.restaurant),
        city_key: cityKey(dish.city),
        item_key: itemKey(dish.item),
        taste,
        quality: taste,
        portion: Math.max(1, taste - 1),
        would_order_again: taste >= 4,
        note: null,
        created_at: daysAgo(40 + index),
        updated_at: daysAgo(3 + index),
      });
    }
  }
  return rows;
}

function discoverReviews(): RestaurantReview[] {
  return [
    {
      id: 'demo-rev-quiet-gem',
      user_id: 'demo-lee',
      restaurant_name: 'Quiet Gem (sample)',
      restaurant_key: 'quiet gem (sample)',
      city: 'Austin',
      rating: 5,
      body: 'Tiny spot, huge value',
      display_name: 'lee (sample)',
      receipt_id: null,
      created_at: daysAgo(4),
      updated_at: daysAgo(4),
    },
    {
      id: 'demo-rev-crowd-1',
      user_id: 'demo-pat',
      restaurant_name: 'Crowd Kitchen (sample)',
      restaurant_key: 'crowd kitchen (sample)',
      city: 'Austin',
      rating: 5,
      body: 'Always packed',
      display_name: 'pat (sample)',
      receipt_id: null,
      created_at: daysAgo(5),
      updated_at: daysAgo(5),
    },
  ];
}

function seed(): DemoState {
  const user = sampleUser();
  const others: User[] = [
    {
      id: 'demo-sam',
      username: 'sam',
      display_name: 'Sam (sample)',
      city: 'Austin',
      country: 'US',
      total_scans: 4,
      best_value_score: 120,
      leaderboard_rank: 2,
      is_premium: false,
      created_at: SEEDED_AT,
    },
    {
      id: 'demo-riley',
      username: 'riley',
      display_name: 'Riley (sample)',
      city: 'Chicago',
      country: 'US',
      total_scans: 3,
      best_value_score: 40,
      leaderboard_rank: 3,
      is_premium: false,
      created_at: SEEDED_AT,
    },
    ...discoverDiners(),
  ];

  const receipts: Receipt[] = [
    {
      id: 'demo-r1',
      user_id: DEMO_USER_ID,
      restaurant_name: 'Sample Burger (sample)',
      location_city: 'Austin',
      location_lat: 30.264,
      location_lng: -97.746,
      country: 'US',
      subtotal: 7.2,
      tax: 0.8,
      total: 8,
      total_calories: 1440,
      calories_per_dollar: 180,
      value_score: 180,
      created_at: daysAgo(1),
    },
    {
      id: 'demo-r2',
      user_id: DEMO_USER_ID,
      restaurant_name: 'Sample Salad (sample)',
      location_city: 'Austin',
      location_lat: 30.269,
      location_lng: -97.741,
      country: 'US',
      subtotal: 12,
      tax: 1,
      total: 13,
      total_calories: 390,
      calories_per_dollar: 30,
      value_score: 30,
      created_at: daysAgo(2),
    },
    ...discoverReceipts(),
  ];

  const lineItems: LineItem[] = [
    {
      id: 'demo-li1',
      receipt_id: 'demo-r1',
      item_name: 'Burger combo (sample)',
      price: 7.2,
      quantity: 1,
      calories: 1440,
    },
    {
      id: 'demo-li2',
      receipt_id: 'demo-r2',
      item_name: 'Garden salad (sample)',
      price: 12,
      quantity: 1,
      calories: 390,
    },
    ...discoverDishItems(),
  ];

  const posts: Post[] = [
    {
      id: 'demo-p1',
      user_id: DEMO_USER_ID,
      receipt_id: 'demo-r1',
      caption: 'Sample score: 180 cal/$ at Sample Burger',
      calories_per_dollar: 180,
      likes_count: 0,
      comments_count: 0,
      created_at: '2026-12-10T19:00:00.000Z',
      user,
    },
      {
        id: 'demo-p2',
        user_id: 'demo-sam',
        caption: 'Sample score: 120 cal/$ at Sample Tacos',
        calories_per_dollar: 120,
        likes_count: 0,
        comments_count: 1,
        created_at: '2026-12-09T19:00:00.000Z',
      },
      {
        id: 'demo-p-hidden-sam',
        user_id: 'demo-sam',
        caption: 'Sample hidden lunch score',
        calories_per_dollar: 90,
        likes_count: 0,
        comments_count: 0,
        created_at: daysAgo(1),
        hidden_at: daysAgo(1),
      },
    {
      id: 'demo-verdict-lee-crowd',
      user_id: 'demo-lee',
      caption: 'Worth the wait',
      likes_count: 0,
      comments_count: 0,
      created_at: '2026-12-08T19:00:00.000Z',
      updated_at: daysAgo(2),
      verdict: 'go',
      restaurant_key: 'crowd kitchen (sample)',
      city_key: 'austin',
      restaurant_name: 'Crowd Kitchen (sample)',
      city: 'Austin',
    },
    {
      id: 'demo-verdict-pat-crowd',
      user_id: 'demo-pat',
      caption: undefined,
      likes_count: 0,
      comments_count: 0,
      created_at: '2026-12-08T18:00:00.000Z',
      updated_at: daysAgo(3),
      verdict: 'avoid',
      restaurant_key: 'crowd kitchen (sample)',
      city_key: 'austin',
      restaurant_name: 'Crowd Kitchen (sample)',
      city: 'Austin',
    },
  ];

  const badges: Badge[] = [
    {
      id: 'badge-first',
      name: 'First Scan',
      description: 'Sample badge for logging a receipt',
      category: 'scans',
      earned: true,
      earned_at: SEEDED_AT,
    },
    {
      id: 'badge-value',
      name: 'Value Hunter',
      description: 'Sample badge for a 150+ score',
      category: 'value_score',
      earned: true,
      earned_at: SEEDED_AT,
    },
    {
      id: 'badge-share',
      name: 'Sharer',
      description: 'Sample badge for posting a score',
      category: 'shares',
      earned: false,
    },
  ];

  const medians: ItemMedian[] = [
    {
      id: 'demo-m1',
      item_name: 'big mac',
      restaurant_name: 'Sample Burger (sample)',
      city: 'Austin',
      median_price: 5.49,
      average_price: 5.49,
      median_calories: 550,
      sample_count: 12,
    },
    {
      id: 'demo-m2',
      item_name: 'burger combo (sample)',
      restaurant_name: 'Sample Burger (sample)',
      city: 'Austin',
      median_price: 6.49,
      average_price: 6.49,
      median_calories: 550,
      sample_count: 12,
    },
  ];

  return {
    user,
    others,
    receipts,
    lineItems,
    posts,
    likes: [],
    comments: [
      {
        id: 'demo-c1',
        postId: 'demo-p2',
        userId: 'demo-sam',
        body: 'Crispy shells',
        displayName: 'Sam (sample)',
        createdAt: '2026-12-11T19:05:00.000Z',
        hiddenAt: null,
      },
    ],
    follows: [
      {
        followerId: DEMO_USER_ID,
        followingId: 'demo-lee',
        createdAt: '2026-12-08T12:00:00.000Z',
      },
    ],
    notifications: [
      {
        id: 'demo-note-hidden-review',
        userId: DEMO_USER_ID,
        actorId: DEMO_USER_ID,
        kind: 'content_hidden',
        postId: null,
        createdAt: new Date(Date.now() + 60_000).toISOString(),
        readAt: null,
        restaurantName: null,
        city: null,
        body: 'Your review of Crowd Kitchen (sample) was hidden for spam. You can appeal.',
        targetType: 'review',
        targetId: 'demo-rev-crowd-ada',
        reason: 'spam',
      },
      {
        id: 'demo-note-like-sam',
        userId: DEMO_USER_ID,
        actorId: 'demo-sam',
        kind: 'like',
        postId: 'demo-p1',
        createdAt: daysAgo(0),
        readAt: null,
        restaurantName: 'Sample Burger (sample)',
        city: 'Austin',
      },
      {
        id: 'demo-note-like-pat',
        userId: DEMO_USER_ID,
        actorId: 'demo-pat',
        kind: 'like',
        postId: 'demo-p1',
        createdAt: daysAgo(0),
        readAt: null,
        restaurantName: 'Sample Burger (sample)',
        city: 'Austin',
      },
      {
        id: 'demo-note-comment-lee',
        userId: DEMO_USER_ID,
        actorId: 'demo-lee',
        kind: 'comment',
        postId: 'demo-p1',
        createdAt: daysAgo(1),
        readAt: null,
        restaurantName: 'Sample Burger (sample)',
        city: 'Austin',
      },
      {
        id: 'demo-note-follow-sam',
        userId: DEMO_USER_ID,
        actorId: 'demo-sam',
        kind: 'follow',
        postId: null,
        createdAt: daysAgo(1),
        readAt: null,
        restaurantName: null,
        city: null,
      },
      {
        id: 'demo-note-go-lee',
        userId: DEMO_USER_ID,
        actorId: 'demo-lee',
        kind: 'go_verdict',
        postId: 'demo-verdict-lee-crowd',
        createdAt: daysAgo(2),
        readAt: '2026-12-10T12:00:00.000Z',
        restaurantName: 'Crowd Kitchen (sample)',
        city: 'Austin',
      },
      {
        id: 'demo-note-bitter',
        userId: DEMO_USER_ID,
        actorId: null,
        kind: 'bitter_trend',
        postId: null,
        createdAt: daysAgo(2),
        readAt: null,
        restaurantName: 'Sample Burger (sample)',
        city: 'Austin',
        body: 'Sample Burger (sample) moved to Solid',
      },
      {
        id: 'demo-note-dish',
        userId: DEMO_USER_ID,
        actorId: null,
        kind: 'dish_trend',
        postId: null,
        createdAt: daysAgo(1),
        readAt: null,
        restaurantName: 'Crowd Kitchen (sample)',
        city: 'Austin',
        itemName: 'Chicken burrito (sample)',
        body: 'Chicken burrito (sample) at Crowd Kitchen (sample) moved to Sweet deal',
      },
      {
        id: 'demo-note-price',
        userId: DEMO_USER_ID,
        actorId: null,
        kind: 'saved_price_change',
        postId: null,
        createdAt: daysAgo(1),
        readAt: null,
        restaurantName: 'Sample Burger (sample)',
        city: 'Austin',
        body: 'Sample Burger (sample) typical price rose to $12.40',
      },
      {
        id: 'demo-note-budget',
        userId: DEMO_USER_ID,
        actorId: null,
        kind: 'budget_reminder',
        postId: null,
        createdAt: daysAgo(3),
        readAt: '2026-12-09T12:00:00.000Z',
        restaurantName: null,
        city: null,
      },
    ],
    notificationPreferences: defaultNotificationPreferences(DEMO_USER_ID),
    notificationDedupe: new Map<string, number>(),
    goVerdictNotices: new Set<string>(),
    favorites: [
      {
        userId: DEMO_USER_ID,
        restaurant_key: 'sample burger (sample)',
        restaurant_name: 'Sample Burger (sample)',
        created_at: daysAgo(4),
      },
    ],
    dishFavorites: [
      {
        userId: DEMO_USER_ID,
        city_key: 'austin',
        restaurant_key: 'crowd kitchen (sample)',
        item_key: 'chicken burrito (sample)',
        item_name: 'Chicken burrito (sample)',
        restaurant_name: 'Crowd Kitchen (sample)',
        city: 'Austin',
        created_at: daysAgo(3),
      },
    ],
    reports: [
      {
        id: 'demo-report-crowd-ada',
        reporterId: 'demo-sam',
        targetType: 'review',
        targetId: 'demo-rev-crowd-ada',
        reason: 'spam',
        note: null,
        status: 'actioned',
        reviewedBy: 'demo-mod',
        reviewedAt: daysAgo(1),
        createdAt: daysAgo(1),
      },
      {
        id: 'demo-report-sam-post',
        reporterId: DEMO_USER_ID,
        targetType: 'post',
        targetId: 'demo-p-hidden-sam',
        reason: 'spam',
        note: null,
        status: 'actioned',
        reviewedBy: 'demo-mod',
        reviewedAt: daysAgo(1),
        createdAt: daysAgo(1),
      },
    ],
    blocks: [],
    appeals: [
      {
        id: 'demo-appeal-sam-post',
        authorId: 'demo-sam',
        targetType: 'post',
        targetId: 'demo-p-hidden-sam',
        reason: 'This was a real lunch photo, not spam.',
        status: 'open',
        decisionNote: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: daysAgo(0),
      },
    ],
    moderationActions: [
      {
        id: 'demo-action-hide-review',
        actorId: 'demo-mod',
        action: 'hide',
        targetType: 'review',
        targetId: 'demo-rev-crowd-ada',
        reason: 'spam',
        createdAt: daysAgo(1),
        automatic: false,
        actorDeleted: false,
      },
      {
        id: 'demo-action-hide-post',
        actorId: null,
        action: 'hide',
        targetType: 'post',
        targetId: 'demo-p-hidden-sam',
        reason: 'spam',
        createdAt: daysAgo(1),
        automatic: true,
        actorDeleted: false,
      },
      {
        id: 'demo-action-score-flag',
        actorId: null,
        action: 'score_flag',
        targetType: 'score_flag',
        targetId: 'demo-score-flag-1',
        reason: 'Rating burst from new accounts',
        createdAt: daysAgo(0),
        automatic: true,
        actorDeleted: false,
      },
    ],
    noticeState: {
      'demo-user:review:demo-rev-crowd-ada': 'content_hidden',
      'demo-sam:post:demo-p-hidden-sam': 'content_hidden',
    },
    monthlyBudget: null,
    exportEvents: [],
    precheck: { pass: 11, warn: 4, override: 1, retake: 3 },
    editorPicks: [
      {
        id: 'demo-editor-boise-1',
        city: 'Boise',
        cityKey: 'boise',
        country: 'US',
        restaurantName: 'Local Table (sample)',
        note: 'Ask for the weekday lunch plate. No crowd score yet.',
      },
    ],
    itemTags: [
      {
        id: 'demo-tag-1',
        line_item_id: 'demo-li1',
        tag: 'filling',
        up_votes: 2,
        down_votes: 0,
        created_at: '2026-12-10T18:20:00.000Z',
      },
    ],
    itemTagTallies: [
      {
        id: 'demo-tally-1',
        item_name: 'burger combo (sample)',
        restaurant_name: 'sample burger (sample)',
        tag: 'filling',
        up_votes: 2,
        down_votes: 0,
      },
      {
        id: 'demo-tally-veggie',
        item_name: 'veggie bowl (sample)',
        restaurant_name: 'crowd kitchen (sample)',
        tag: 'vegetarian',
        up_votes: 4,
        down_votes: 0,
      },
      {
        id: 'demo-tally-salad',
        item_name: 'garden salad (sample)',
        restaurant_name: 'sample salad (sample)',
        tag: 'vegetarian',
        up_votes: 3,
        down_votes: 0,
      },
      {
        id: 'demo-tally-burrito-filling',
        item_name: 'chicken burrito (sample)',
        restaurant_name: 'crowd kitchen (sample)',
        tag: 'filling',
        up_votes: 4,
        down_votes: 0,
      },
      {
        id: 'demo-tally-burrito-fresh',
        item_name: 'chicken burrito (sample)',
        restaurant_name: 'crowd kitchen (sample)',
        tag: 'fresh',
        up_votes: 3,
        down_votes: 1,
      },
    ],
    itemTagVotes: [],
    scoreWrites: Array.from({ length: 8 }, (_, index) => ({
      userId: DEMO_USER_ID,
      kind: 'rating' as const,
      restaurantKey: 'sample salad (sample)',
      createdAt: new Date(Date.now() - index * 60_000).toISOString(),
    })),
    scoreFlags: [
      {
        id: 'demo-score-flag-1',
        restaurant_key: 'crowd kitchen (sample)',
        city_key: 'austin',
        restaurant_name: 'Crowd Kitchen (sample)',
        city: 'Austin',
        rating_count: 6,
        window_started_at: daysAgo(0),
        created_at: daysAgo(0),
        status: 'pending',
      },
    ],
    ratings: [
      {
        id: 'demo-rate-1',
        user_id: DEMO_USER_ID,
        receipt_id: 'demo-r1',
        line_item_id: null,
        restaurant_key: 'sample burger (sample)',
        city_key: 'austin',
        item_key: null,
        taste: 5,
        quality: 4,
        portion: 5,
        would_order_again: true,
        note: 'Crispy and filling',
        created_at: '2026-12-10T18:10:00.000Z',
        updated_at: '2026-12-10T18:10:00.000Z',
      },
      {
        id: 'demo-rate-2',
        user_id: DEMO_USER_ID,
        receipt_id: 'demo-r1',
        line_item_id: 'demo-li1',
        restaurant_key: 'sample burger (sample)',
        city_key: 'austin',
        item_key: 'burger combo (sample)',
        taste: 5,
        quality: 4,
        portion: 4,
        would_order_again: true,
        note: null,
        created_at: '2026-12-10T18:11:00.000Z',
        updated_at: '2026-12-10T18:11:00.000Z',
      },
      {
        id: 'demo-rate-3',
        user_id: 'demo-sam',
        receipt_id: 'demo-r1',
        line_item_id: null,
        restaurant_key: 'sample burger (sample)',
        city_key: 'austin',
        item_key: null,
        taste: 4,
        quality: 4,
        portion: 3,
        would_order_again: true,
        note: null,
        created_at: '2026-12-11T18:10:00.000Z',
        updated_at: '2026-12-11T18:10:00.000Z',
      },
      ...discoverRatings(),
      ...discoverItemRatings(),
    ],
    isModerator: false,
    reviews: [
      {
        id: 'demo-rev-1',
        user_id: 'demo-sam',
        restaurant_name: 'Sample Burger (sample)',
        restaurant_key: 'sample burger (sample)',
        city: 'Austin',
        rating: 5,
        body: 'Huge portions for the price',
        display_name: 'Sam (sample)',
        receipt_id: null,
        created_at: '2026-12-11T18:00:00.000Z',
        updated_at: '2026-12-11T18:00:00.000Z',
      },
      {
        id: 'demo-rev-2',
        user_id: 'demo-user',
        restaurant_name: 'Sample Burger (sample)',
        restaurant_key: 'sample burger (sample)',
        city: 'Austin',
        rating: 4,
        body: 'Solid weeknight deal',
        display_name: 'Ada (sample)',
        receipt_id: 'demo-r1',
        created_at: '2026-12-10T18:00:00.000Z',
        updated_at: '2026-12-10T18:00:00.000Z',
      },
      {
        id: 'demo-rev-crowd-ada',
        user_id: 'demo-user',
        restaurant_name: 'Crowd Kitchen (sample)',
        restaurant_key: 'crowd kitchen (sample)',
        city: 'Austin',
        rating: 4,
        body: 'Fast lunch, fair price',
        display_name: 'Ada (sample)',
        receipt_id: null,
        created_at: daysAgo(2),
        updated_at: daysAgo(2),
        hidden_at: daysAgo(1),
      },
      ...discoverReviews(),
    ],
    badges,
    medians,
    seq: 100,
  };
}

let state: DemoState = seed();

export function resetDemoState(): void {
  state = seed();
}

function nextId(prefix: string): string {
  state.seq += 1;
  return `${prefix}-${state.seq}`;
}

function copyUser(user: User): User {
  return { ...user };
}

function demoModeratorEmail(email: string): boolean {
  const local = email.split('@')[0]?.trim().toLowerCase() ?? '';
  return (
    local === 'moderator' ||
    local.startsWith('moderator') ||
    local === 'admin' ||
    local.startsWith('admin')
  );
}

export function demoSignIn(email: string): User {
  const local = email.split('@')[0]?.trim() || 'demo';
  state.user.username = local;
  state.user.display_name = `${local} (sample)`;
  state.user.time_zone = deviceTimeZone();
  state.isModerator = demoModeratorEmail(email);
  return copyUser(state.user);
}

export function demoSignUp(email: string, username: string): User {
  const name = clipText(username.trim() || email.split('@')[0]?.trim() || 'demo', USERNAME_MAX) || 'demo';
  state.user.username = name;
  state.user.display_name = clipText(`${name} (sample)`, DISPLAY_NAME_MAX);
  state.user.time_zone = deviceTimeZone();
  state.isModerator = demoModeratorEmail(email);
  return copyUser(state.user);
}

export function demoIsModerator(): boolean {
  return state.isModerator;
}

export function demoCurrentUser(): User {
  const zone = deviceTimeZone();
  if (zone && state.user.time_zone !== zone) state.user.time_zone = zone;
  return copyUser(state.user);
}

export function demoScanStreak(userId: string, now: Date = new Date()): number {
  return currentStreak(
    state.receipts
      .filter((receipt) => receipt.user_id === userId && receipt.total > 0)
      .map((receipt) => receipt.created_at),
    now,
  );
}

export function demoSetMonthlyBudget(userId: string, amount: number | null): number | null {
  if (userId !== state.user.id) {
    throw new Error('Failed to save monthly budget: profile not found');
  }
  if (!isValidMonthlyBudget(amount)) {
    throw new Error('Failed to save monthly budget: enter an amount greater than 0');
  }
  state.monthlyBudget = amount == null ? null : Math.round(amount * 100) / 100;
  return state.monthlyBudget;
}

export function demoMonthlyInsights(userId: string, month?: string | null): MonthlyInsights {
  const zone = state.user.time_zone || deviceTimeZone() || 'UTC';
  const resolved = monthStart(month) ?? currentLocalMonth(new Date(), zone);
  const receipts = state.receipts.filter((receipt) => receipt.user_id === userId);
  const receiptIds = new Set(receipts.map((receipt) => receipt.id));
  const bitter = demoBitterTables().restaurants;
  return summarizeMonthlyInsights({
    month: resolved,
    timeZone: zone,
    budget: userId === state.user.id ? state.monthlyBudget : null,
    receipts: receipts.map((receipt) => ({
      id: receipt.id,
      restaurantName: receipt.restaurant_name,
      city: receipt.location_city,
      total: receipt.total,
      totalCalories: receipt.total_calories,
      caloriesPerDollar: receipt.calories_per_dollar,
      createdAt: receipt.created_at,
      receiptDate: receipt.receipt_date,
    })),
    lineItems: state.lineItems
      .filter((item) => receiptIds.has(item.receipt_id))
      .map((item) => ({
        receiptId: item.receipt_id,
        itemName: item.item_name,
        price: item.price,
        quantity: item.quantity,
      })),
    medians: state.medians.map((median) => ({
      itemName: median.item_name,
      restaurantName: median.restaurant_name,
      city: median.city,
      medianPrice: median.median_price,
    })),
    bitterScores: bitter.map((row) => ({
      restaurantKey: row.restaurantKey,
      cityKey: row.cityKey,
      score: row.score,
    })),
  });
}

export function demoWeekInReview(userId: string, sinceIso: string): WeekInReview {
  return summarizeWeek(
    state.receipts
      .filter((receipt) => receipt.user_id === userId && receipt.created_at >= sinceIso)
      .map((receipt) => ({
        id: receipt.id,
        restaurantName: receipt.restaurant_name,
        total: receipt.total,
        totalCalories: receipt.total_calories,
        caloriesPerDollar: receipt.calories_per_dollar,
        createdAt: receipt.created_at,
      })),
  );
}

export function demoRestaurantSpots(): Array<{
  restaurant_name: string;
  location_city: string | null;
  location_lat: number | null;
  location_lng: number | null;
  best_score: number;
  scan_count: number;
}> {
  const groups = new Map<
    string,
    {
      restaurant_name: string;
      location_city: string | null;
      location_lat: number | null;
      location_lng: number | null;
      best_score: number;
      scan_count: number;
    }
  >();

  for (const receipt of state.receipts) {
    if (!(Number(receipt.total) > 0)) continue;
    const city = receipt.location_city ?? '';
    const lat = receipt.location_lat ?? null;
    const lng = receipt.location_lng ?? null;
    const key = `${restaurantKey(receipt.restaurant_name)}|${cityKey(city)}`;
    const score = Number(receipt.calories_per_dollar) || 0;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        restaurant_name: receipt.restaurant_name,
        location_city: city,
        location_lat: lat,
        location_lng: lng,
        best_score: score,
        scan_count: 1,
      });
    } else {
      existing.scan_count += 1;
      if (score > existing.best_score) {
        existing.best_score = score;
        existing.restaurant_name = receipt.restaurant_name;
        existing.location_city = city;
        if (lat != null && lng != null) {
          existing.location_lat = lat;
          existing.location_lng = lng;
        }
      } else if (existing.location_lat == null && lat != null && lng != null) {
        existing.location_lat = lat;
        existing.location_lng = lng;
      }
    }
  }

  return [...groups.values()];
}

export function demoScannedRestaurantNames(userId: string): string[] {
  const names = new Set<string>();
  for (const receipt of state.receipts) {
    if (receipt.user_id !== userId || !(receipt.total > 0)) continue;
    const name = receipt.restaurant_name.trim();
    if (name.length > 0) names.add(name);
  }
  return [...names];
}

export function demoRecentReceipts(userId: string, limit: number): Receipt[] {
  return state.receipts
    .filter((receipt) => receipt.user_id === userId)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, limit)
    .map((receipt) => ({ ...receipt }));
}

export function demoReceiptHistory(
  userId: string,
  options: {
    query?: string;
    limit?: number;
    sort?: string;
    cursor?: HistoryCursor | null;
  } = {},
): Receipt[] {
  const needle = normalizeReceiptSearch(options.query).toLowerCase();
  const limit = options.limit ?? 20;
  const sort = historySort(options.sort);
  const cursor = options.cursor ?? null;
  const rows = state.receipts
    .filter((receipt) => receipt.user_id === userId)
    .filter((receipt) => needle.length === 0 || receipt.restaurant_name.toLowerCase().includes(needle));
  const ordered = sortHistoryReceipts(rows, sort);
  const page = cursor ? ordered.filter((receipt) => isAfterHistory(receipt, sort, cursor)) : ordered;
  return page.slice(0, limit).map((receipt) => ({ ...receipt }));
}

function publicLeaderboardUser(person: User): LeaderboardEntry['user'] {
  return {
    id: person.id,
    display_name: person.display_name,
    ...(person.city ? { city: person.city } : {}),
    ...(person.country ? { country: person.country } : {}),
  };
}

export function demoLeaderboard(
  city?: string,
  page?: { period?: 'weekly' | 'alltime'; limit?: number; offset?: number },
): LeaderboardEntry[] {
  const period = page?.period ?? 'alltime';
  const limit = Math.min(100, Math.max(1, page?.limit ?? 50));
  const offset = Math.max(0, page?.offset ?? 0);
  const people = [state.user, ...state.others];

  let rows: Array<{ user: LeaderboardEntry['user']; best_score: number; total_scans: number }>;
  if (period === 'weekly') {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const byUser = new Map<string, { score: number; scans: number }>();
    for (const receipt of state.receipts) {
      if (!(receipt.total > 0)) continue;
      const when = new Date(receipt.created_at).getTime();
      if (Number.isNaN(when) || when < weekAgo) continue;
      const current = byUser.get(receipt.user_id) ?? { score: 0, scans: 0 };
      current.scans += 1;
      current.score = Math.max(current.score, receipt.calories_per_dollar);
      byUser.set(receipt.user_id, current);
    }
    rows = [];
    for (const [userId, stats] of byUser) {
      const person = people.find((row) => row.id === userId);
      if (!person || isHidden(person.hidden_at) || (city && person.city !== city)) continue;
      rows.push({
        user: publicLeaderboardUser(person),
        best_score: stats.score,
        total_scans: stats.scans,
      });
    }
  } else {
    rows = people
      .filter((person) => person.total_scans > 0 && !isHidden(person.hidden_at) && (!city || person.city === city))
      .map((person) => ({
        user: publicLeaderboardUser(person),
        best_score: person.best_value_score,
        total_scans: person.total_scans,
      }));
  }

  rows.sort((a, b) => {
    if (b.best_score !== a.best_score) return b.best_score - a.best_score;
    if (a.user.id < b.user.id) return -1;
    if (a.user.id > b.user.id) return 1;
    return 0;
  });
  return rows.slice(offset, offset + limit).map((row, index) => ({
    rank: offset + index + 1,
    user: row.user,
    best_score: row.best_score,
    total_scans: row.total_scans,
  }));
}

function demoViewerScope(country?: string, city?: string): { country: string | null; city: string | null } {
  return {
    country: normalizeCountryCode(country) ?? normalizeCountryCode(state.user.country),
    city: (city?.trim() || state.user.city || '').trim() || null,
  };
}

function demoBlockedIds(): Set<string> {
  return new Set(demoMyBlocks(DEMO_USER_ID));
}

export function demoScopedDinerLeaderboard(options: {
  period: LeaderboardPeriod;
  scope: LeaderboardScope;
  limit: number;
  offset: number;
  country?: string;
  city?: string;
}): ScopedDinerLeaderboard {
  const viewer = demoViewerScope(options.country, options.city);
  const blocked = demoBlockedIds();
  const people = [state.user, ...state.others];
  let rows: Array<{ id: string; score: number; user: LeaderboardEntry['user']; total_scans: number }>;

  if (options.period === 'weekly') {
    const byUser = new Map<string, { score: number; scans: number }>();
    for (const receipt of state.receipts) {
      if (!(receipt.total > 0)) continue;
      if (!inUtcWeek(receipt.created_at)) continue;
      const current = byUser.get(receipt.user_id) ?? { score: 0, scans: 0 };
      current.scans += 1;
      current.score = Math.max(current.score, receipt.calories_per_dollar);
      byUser.set(receipt.user_id, current);
    }
    rows = [];
    for (const [userId, stats] of byUser) {
      const person = people.find((row) => row.id === userId);
      if (!person || isHidden(person.hidden_at) || blocked.has(person.id)) continue;
      if (!dinerMatchesScope(person, options.scope, viewer)) continue;
      rows.push({
        id: person.id,
        score: stats.score,
        user: publicLeaderboardUser(person),
        total_scans: stats.scans,
      });
    }
  } else {
    rows = people
      .filter(
        (person) =>
          person.total_scans > 0 &&
          !isHidden(person.hidden_at) &&
          !blocked.has(person.id) &&
          dinerMatchesScope(person, options.scope, viewer),
      )
      .map((person) => ({
        id: person.id,
        score: person.best_value_score,
        user: publicLeaderboardUser(person),
        total_scans: person.total_scans,
      }));
  }

  const ranked = rankByScoreThenId(rows);
  const viewerRank = ranked.find((row) => row.id === DEMO_USER_ID)?.rank ?? null;
  return {
    entries: ranked.slice(options.offset, options.offset + options.limit).map((row) => ({
      rank: row.rank,
      user: row.user,
      best_score: row.score,
      total_scans: row.total_scans,
    })),
    viewerRank,
  };
}

function demoRestaurantCountry(restaurantKeyValue: string, cityKeyValue: string): string | null {
  const counts = new Map<string, number>();
  for (const receipt of state.receipts) {
    if (!(receipt.total > 0)) continue;
    if (restaurantKey(receipt.restaurant_name) !== restaurantKeyValue) continue;
    if (cityKey(receipt.location_city) !== cityKeyValue) continue;
    const code = normalizeCountryCode(receipt.country);
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] ?? null;
}

/** Mirrors SQL: a spot is in a country when any visible scored receipt there has it. */
function demoRestaurantInCountry(
  restaurantKeyValue: string,
  cityKeyValue: string,
  country: string | null,
): boolean {
  if (!country) return false;
  return state.receipts.some(
    (receipt) =>
      receipt.total > 0 &&
      restaurantKey(receipt.restaurant_name) === restaurantKeyValue &&
      cityKey(receipt.location_city) === cityKeyValue &&
      normalizeCountryCode(receipt.country) === country &&
      !isHidden([state.user, ...state.others].find((person) => person.id === receipt.user_id)?.hidden_at),
  );
}

export function demoScopedRestaurantLeaderboard(options: {
  period: LeaderboardPeriod;
  scope: LeaderboardScope;
  limit: number;
  offset: number;
  country?: string;
  city?: string;
}): RestaurantLeaderboardEntry[] {
  const viewer = demoViewerScope(options.country, options.city);
  const currentWeek = utcWeekStart();
  const source =
    options.period === 'weekly'
      ? demoBitterWeeks()
          .filter((row) => row.weekStart === currentWeek)
          .map((row) => {
            const live = demoBitterTables().restaurants.find(
              (score) => score.restaurantKey === row.restaurantKey && score.cityKey === row.cityKey,
            );
            return {
              restaurantKey: row.restaurantKey,
              cityKey: row.cityKey,
              restaurantName: live?.restaurantName ?? row.restaurantKey,
              city: live?.city ?? row.cityKey,
              score: row.score,
              band: row.band,
              sampleCount: row.sampleCount,
              confidence: bitterConfidence(row.sampleCount),
            };
          })
      : demoBitterTables().restaurants.map((row) => ({
          restaurantKey: row.restaurantKey,
          cityKey: row.cityKey,
          restaurantName: row.restaurantName,
          city: row.city,
          score: row.score,
          band: row.band,
          sampleCount: row.sampleCount,
          confidence: row.confidence,
        }));

  const qualified = source
    .filter((row) => restaurantQualifies(row.sampleCount, row.confidence))
    .map((row) => ({
      ...row,
      country: demoRestaurantCountry(row.restaurantKey, row.cityKey),
      id: `${row.restaurantKey}|${row.cityKey}`,
    }))
    .filter((row) =>
      options.scope === 'country'
        ? demoRestaurantInCountry(row.restaurantKey, row.cityKey, viewer.country)
        : restaurantMatchesScope(row, options.scope, viewer),
    );

  return rankByScoreThenId(qualified)
    .slice(options.offset, options.offset + options.limit)
    .map((row) => ({
      rank: row.rank,
      restaurantKey: row.restaurantKey,
      cityKey: row.cityKey,
      restaurantName: row.restaurantName,
      city: row.city,
      country: row.country,
      score: row.score,
      band: row.band,
      confidence: row.confidence,
      sampleCount: row.sampleCount,
    }));
}

export function demoUserBadges(): Badge[] {
  return state.badges.map((badge) => ({ ...badge }));
}

export function demoFindReceiptByClientRequestId(
  userId: string,
  clientRequestId: string,
): Receipt | null {
  const found = state.receipts.find(
    (receipt) => receipt.user_id === userId && receipt.client_request_id === clientRequestId,
  );
  return found ? { ...found } : null;
}

export function demoSaveReceipt(
  receiptId: string,
  userId: string,
  params: {
    restaurantName: string;
    subtotal: number;
    total: number;
    totalCalories: number;
    locationCity?: string;
    locationLat?: number | null;
    locationLng?: number | null;
    imageHash?: string | null;
    tax?: number;
    receiptDate?: string | null;
    clientRequestId?: string | null;
  }
): Receipt {
  const tax =
    params.tax != null && Number.isFinite(params.tax)
      ? Math.max(0, params.tax)
      : Math.max(0, params.total - params.subtotal);
  const caloriesPerDollar = calculateValueScore(params.totalCalories, params.total);
  const valueScore = Math.round(caloriesPerDollar);
  const storedClientRequestId = params.clientRequestId?.trim() || '';
  if (storedClientRequestId) {
    const duplicate = state.receipts.find(
      (receipt) =>
        receipt.user_id === userId && receipt.client_request_id === storedClientRequestId,
    );
    if (duplicate) return { ...duplicate };
  }
  const existing = state.receipts.find((receipt) => receipt.id === receiptId);
  const saved: Receipt = {
    id: receiptId,
    user_id: userId,
    restaurant_name: clipText(params.restaurantName, RESTAURANT_NAME_MAX),
    location_city: params.locationCity ? clipText(params.locationCity, CITY_MAX) : params.locationCity,
    location_lat: params.locationLat ?? existing?.location_lat ?? undefined,
    location_lng: params.locationLng ?? existing?.location_lng ?? undefined,
    country: existing?.country ?? normalizeCountryCode(state.user.country),
    subtotal: params.subtotal,
    tax,
    total: params.total,
    total_calories: params.totalCalories,
    calories_per_dollar: parseFloat(caloriesPerDollar.toFixed(2)),
    value_score: valueScore,
    image_url: existing?.image_url,
    image_hash: params.imageHash?.trim().toLowerCase() || existing?.image_hash || null,
    receipt_date:
      params.receiptDate !== undefined
        ? params.receiptDate?.trim()
          ? params.receiptDate.trim()
          : null
        : existing?.receipt_date ?? null,
    client_request_id: storedClientRequestId || existing?.client_request_id || null,
    created_at: existing?.created_at || new Date().toISOString(),
  };
  if (existing) {
    Object.assign(existing, saved);
  } else {
    state.receipts.unshift(saved);
  }
  for (const rating of state.ratings) {
    if (rating.receipt_id === receiptId) {
      rating.restaurant_key = restaurantKey(saved.restaurant_name);
      rating.city_key = cityKey(saved.location_city);
    }
  }
  const scored = state.receipts.filter((receipt) => receipt.user_id === userId && receipt.total > 0);
  state.user.total_scans = scored.length;
  state.user.best_value_score = scored.reduce(
    (best, receipt) => Math.max(best, receipt.value_score),
    0
  );
  demoMaybeBudgetReminder(userId);
  return { ...saved };
}

export function demoMarkOnboarded(): string {
  const stamped = state.user.onboarded_at ?? new Date().toISOString();
  state.user.onboarded_at = stamped;
  return stamped;
}

export function demoUpdateProfile(
  userId: string,
  updates: {
    display_name?: string;
    city?: string;
    country?: string | null;
    dietary_preferences?: User['dietary_preferences'];
  }
): User {
  if (userId === state.user.id) {
    if (updates.display_name !== undefined) {
      state.user.display_name = clipText(updates.display_name, DISPLAY_NAME_MAX);
    }
    if (updates.city !== undefined) state.user.city = clipText(updates.city, CITY_MAX);
    if (updates.country !== undefined) state.user.country = normalizeCountryCode(updates.country);
    if (updates.dietary_preferences !== undefined) {
      state.user.dietary_preferences = updates.dietary_preferences;
    }
    return copyUser(state.user);
  }
  const other = state.others.find((person) => person.id === userId);
  if (!other) {
    throw new Error('Failed to update profile: sample user not found');
  }
  if (updates.display_name !== undefined) other.display_name = updates.display_name;
  if (updates.city !== undefined) other.city = updates.city;
  if (updates.country !== undefined) other.country = normalizeCountryCode(updates.country);
  if (updates.dietary_preferences !== undefined) other.dietary_preferences = updates.dietary_preferences;
  return copyUser(other);
}

export function demoFetchReceipt(receiptId: string): Receipt {
  const receipt = state.receipts.find((row) => row.id === receiptId);
  if (!receipt) throw new Error('Failed to fetch receipt: sample receipt not found');
  return { ...receipt };
}

export function demoFetchLineItems(receiptId: string): LineItem[] {
  return state.lineItems
    .filter((item) => item.receipt_id === receiptId)
    .map((item) => ({ ...item }));
}

export function demoFetchItemMedian(
  itemName: string,
  restaurantName?: string,
  city?: string
): ItemMedian | null {
  const name = itemName.toLowerCase().trim();
  const match = state.medians.find((median) => {
    if (median.item_name !== name && !name.includes(median.item_name)) return false;
    if (restaurantName?.trim() && restaurantKey(median.restaurant_name ?? '') !== restaurantKey(restaurantName)) return false;
    if (city?.trim() && cityKey(median.city) !== cityKey(city)) return false;
    return true;
  });
  return match ? { ...match } : null;
}

export function demoCreatePost(
  userId: string,
  params: { receiptId?: string; caption: string; imageUrl?: string }
): Post {
  const receipt = params.receiptId
    ? state.receipts.find((row) => row.id === params.receiptId && row.user_id === userId)
    : undefined;
  const scored = receipt != null && receipt.total > 0 ? receipt.calories_per_dollar : null;
  const post: Post = {
    id: nextId('demo-post'),
    user_id: userId,
    receipt_id: params.receiptId,
    caption: clipText(params.caption, CAPTION_MAX),
    image_url: params.imageUrl,
    calories_per_dollar: scored,
    likes_count: 0,
    comments_count: 0,
    created_at: new Date().toISOString(),
    user: userId === state.user.id ? copyUser(state.user) : undefined,
  };
  state.posts.unshift(post);
  const shareBadge = state.badges.find((badge) => badge.id === 'badge-share');
  if (shareBadge && !shareBadge.earned) {
    shareBadge.earned = true;
    shareBadge.earned_at = post.created_at;
  }
  return { ...post };
}

function demoActorName(userId: string): string | null {
  if (userId === 'demo-mod') return 'Sample moderator';
  const person = demoPerson(userId);
  if (!person) return null;
  return person.display_name || person.username || null;
}

function demoAuthorName(userId: string | null): string {
  if (!userId) return 'BiteBack';
  if (userId === 'demo-mod') return 'Sample moderator';
  if (userId === state.user.id) return state.user.display_name || state.user.username;
  const other = state.others.find((person) => person.id === userId);
  return other?.display_name || other?.username || 'Diner';
}

function newestFirst<T extends { id: string; created_at?: string; createdAt?: string }>(left: T, right: T): number {
  const leftAt = left.created_at ?? left.createdAt ?? '';
  const rightAt = right.created_at ?? right.createdAt ?? '';
  if (leftAt !== rightAt) return leftAt < rightAt ? 1 : -1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

function demoAuthorHidden(userId: string): boolean {
  const person = demoPerson(userId);
  return isHidden(person?.hidden_at);
}

function demoBlocked(authorId: string): boolean {
  return state.blocks.some(
    (block) => block.blockerId === state.user.id && block.blockedId === authorId,
  );
}

function demoPostVisible(post: Post): boolean {
  if (post.user_id === state.user.id) return true;
  if (isHidden(post.hidden_at) || demoAuthorHidden(post.user_id) || demoBlocked(post.user_id)) {
    return false;
  }
  return true;
}

export function demoRecentPosts(
  limit: number,
  authorIds?: string[],
  cursor?: TimeIdCursor | null,
): Post[] {
  const allowed = authorIds ? new Set(authorIds) : null;
  const ordered = state.posts
    .filter((post) => (allowed ? allowed.has(post.user_id) : true))
    .filter(demoPostVisible)
    .slice()
    .sort(newestFirst);
  const page = cursor ? ordered.filter((post) => isAfterTimeId(post, cursor)) : ordered;
  return page.slice(0, limit).map((post) => ({
    ...post,
    author_name: demoAuthorName(post.user_id),
  }));
}

function demoPerson(userId: string): User | undefined {
  if (userId === state.user.id) return state.user;
  return state.others.find((person) => person.id === userId);
}

export function demoDinerProfile(userId: string): DinerProfile {
  const person = demoPerson(userId);
  if (!person) throw new Error('Failed to fetch diner: diner not found');
  if (userId !== state.user.id && isHidden(person.hidden_at)) {
    throw new Error('Failed to fetch diner: diner not found');
  }
  return {
    id: person.id,
    display_name: person.display_name || person.username,
    city: person.city ?? null,
    best_value_score: person.best_value_score,
    total_scans: person.total_scans,
    hidden_at: person.hidden_at ?? null,
  };
}

export function demoFollowCounts(userId: string): { followers: number; following: number } {
  return {
    followers: state.follows.filter((follow) => follow.followingId === userId).length,
    following: state.follows.filter((follow) => follow.followerId === userId).length,
  };
}

export function demoDinerPosts(userId: string, limit: number, cursor?: TimeIdCursor | null): Post[] {
  return demoRecentPosts(limit, [userId], cursor);
}

function demoBlocksEachOther(userId: string, actorId: string | null): boolean {
  if (!actorId) return false;
  return state.blocks.some(
    (block) =>
      (block.blockerId === userId && block.blockedId === actorId) ||
      (block.blockerId === actorId && block.blockedId === userId),
  );
}

function demoNotificationVisible(note: DemoNotification): boolean {
  if (
    isModerationNotice(note.kind) ||
    note.kind === 'moderation' ||
    note.kind === 'account_security'
  ) return true;
  if (note.actorId && demoAuthorHidden(note.actorId)) return false;
  if (demoBlocksEachOther(note.userId, note.actorId)) return false;
  return true;
}

function demoTargetKey(kind: NotificationKind, postId: string | null, restaurantName: string | null, city: string | null): string {
  if (kind === 'follow') return 'follow';
  if (kind === 'budget_reminder') return 'budget';
  if (kind === 'bitter_trend') return `${restaurantKey(restaurantName ?? '')}|${cityKey(city ?? '')}`;
  if (kind === 'dish_trend' || kind === 'saved_price_change') {
    return `${restaurantKey(restaurantName ?? '')}|${cityKey(city ?? '')}`;
  }
  return postId ?? '';
}

function demoNotify(
  userId: string,
  actorId: string | null,
  kind: NotificationKind,
  postId: string | null,
  restaurantName: string | null = null,
  city: string | null = null,
): void {
  if (actorId && actorId === userId && kind !== 'budget_reminder') return;
  if (actorId && demoAuthorHidden(actorId)) return;
  if (demoBlocksEachOther(userId, actorId)) return;
  if (userId === state.user.id && !notificationKindEnabled(state.notificationPreferences, kind)) return;
  const post = postId ? state.posts.find((row) => row.id === postId) : undefined;
  const place = restaurantName ?? post?.restaurant_name ?? null;
  const placeCity = city ?? post?.city ?? null;
  const dedupeKey = `${userId}|${actorId ?? 'system'}|${kind}|${demoTargetKey(kind, postId, place, placeCity)}`;
  const last = state.notificationDedupe.get(dedupeKey);
  if (last != null && Date.now() - last < 24 * 60 * 60 * 1000) return;
  state.notificationDedupe.set(dedupeKey, Date.now());
  state.notifications.unshift({
    id: nextId('demo-note'),
    userId,
    actorId,
    kind,
    postId,
    createdAt: new Date().toISOString(),
    readAt: null,
    restaurantName: place,
    city: placeCity,
  });
}

function demoMaybeBudgetReminder(userId: string): void {
  if (userId !== state.user.id || state.monthlyBudget == null) return;
  const insights = demoMonthlyInsights(userId);
  if (insights.projectedSpend > state.monthlyBudget) {
    demoNotify(userId, null, 'budget_reminder', null);
  }
}

export function demoNotifications(
  userId: string,
  limit: number,
  cursor?: TimeIdCursor | null,
): AppNotification[] {
  const ordered = state.notifications
    .filter((note) => note.userId === userId && demoNotificationVisible(note))
    .map((note) => {
      const post = note.postId ? state.posts.find((row) => row.id === note.postId) : undefined;
      const needsPost = note.kind === 'like' || note.kind === 'comment' || note.kind === 'go_verdict';
      return {
        id: note.id,
        user_id: note.userId,
        actor_id: note.actorId,
        kind: note.kind,
        post_id: note.postId,
        created_at: note.createdAt,
        read_at: note.readAt,
        actor_name:
          (note.actorId && demoAuthorHidden(note.actorId)) ||
          demoBlocksEachOther(note.userId, note.actorId)
            ? 'BiteBack'
            : demoAuthorName(note.actorId),
        restaurant_name: note.restaurantName ?? post?.restaurant_name ?? null,
        city: note.city ?? post?.city ?? null,
        item_name: note.itemName ?? null,
        receipt_id: post?.receipt_id ?? null,
        post_hidden: Boolean(post?.hidden_at),
        post_missing: needsPost && (!note.postId || !post),
        body: note.body ?? null,
        target_type: note.targetType ?? null,
        target_id: note.targetId ?? null,
        reason: note.reason ?? null,
      };
    })
    .sort(newestFirst);
  const page = cursor ? ordered.filter((note) => isAfterTimeId(note, cursor)) : ordered;
  return page.slice(0, limit);
}

export function demoRestaurantReviews(
  restaurantName: string,
  userId?: string,
  options: { limit?: number; cursor?: TimeIdCursor | null; city?: string } = {},
): { reviews: RestaurantReview[]; summary: ReviewSummary; mine: RestaurantReview | null } {
  const key = restaurantKey(restaurantName);
  const city = cityKey(options.city);
  const limit = options.limit ?? 20;
  const matching = state.reviews
    .filter((review) => review.restaurant_key === key)
    .filter((review) => city.length === 0 || cityKey(review.city) === city)
    .slice()
    .sort(newestFirst);
  const visible = matching.filter(
    (review) =>
      review.user_id === state.user.id ||
      (!isHidden(review.hidden_at) && !demoAuthorHidden(review.user_id)),
  );
  const counted = matching.filter(
    (review) => !isHidden(review.hidden_at) && !demoAuthorHidden(review.user_id),
  );
  const summary =
    counted.length === 0
      ? emptyReviewSummary()
      : summarizeReviews(
          counted.map((review) => review.rating),
          false,
        );
  const page = options.cursor ? visible.filter((review) => isAfterTimeId(review, options.cursor as TimeIdCursor)) : visible;
  const mine = userId ? matching.find((review) => review.user_id === userId) ?? null : null;
  return {
    reviews: page.slice(0, limit).map((review) => ({ ...review })),
    summary,
    mine: mine ? { ...mine } : null,
  };
}

export function demoUnreadNotificationCount(userId: string): number {
  return state.notifications.filter(
    (note) => note.userId === userId && note.readAt == null && demoNotificationVisible(note),
  ).length;
}

export function demoMarkNotificationsRead(userId: string, ids: string[]): void {
  if (ids.length === 0) return;
  const shown = new Set(ids);
  const readAt = new Date().toISOString();
  state.notifications = state.notifications.map((note) =>
    note.userId === userId && shown.has(note.id) && note.readAt == null ? { ...note, readAt } : note
  );
}

export function demoMarkAllNotificationsRead(userId: string): void {
  const readAt = new Date().toISOString();
  state.notifications = state.notifications.map((note) =>
    note.userId === userId && note.readAt == null ? { ...note, readAt } : note
  );
}

export function demoGetNotificationPreferences(userId: string): NotificationPreferences {
  if (userId !== state.user.id) return defaultNotificationPreferences(userId);
  return { ...state.notificationPreferences };
}

export function demoSetNotificationPreferences(
  userId: string,
  prefs: Omit<NotificationPreferences, 'user_id' | 'updated_at'>,
): NotificationPreferences {
  if (userId !== state.user.id) throw new Error('Failed to save notification settings: not signed in');
  state.notificationPreferences = {
    user_id: userId,
    likes: prefs.likes,
    comments: prefs.comments,
    follows: prefs.follows,
    go_verdicts: prefs.go_verdicts,
    bitter_trends: prefs.bitter_trends,
    budget_reminders: prefs.budget_reminders,
    saved_changes: prefs.saved_changes,
    updated_at: new Date().toISOString(),
  };
  return { ...state.notificationPreferences };
}

function demoClearUnread(
  userId: string,
  actorId: string,
  kind: NotificationKind,
  postId: string | null
): void {
  const index = state.notifications.findIndex(
    (note) =>
      note.userId === userId &&
      note.actorId === actorId &&
      note.kind === kind &&
      note.postId === postId &&
      note.readAt == null
  );
  if (index !== -1) state.notifications.splice(index, 1);
}

export function demoFollowing(userId: string): string[] {
  return state.follows
    .filter((follow) => follow.followerId === userId)
    .map((follow) => follow.followingId);
}

export function demoSetFollow(userId: string, targetId: string, following: boolean): void {
  if (userId === targetId) throw new Error('Failed to update follow: cannot follow yourself');
  const index = state.follows.findIndex(
    (follow) => follow.followerId === userId && follow.followingId === targetId
  );
  if (following && index === -1) {
    state.follows.push({
      followerId: userId,
      followingId: targetId,
      createdAt: new Date().toISOString(),
    });
    demoNotify(targetId, userId, 'follow', null);
  } else if (!following && index !== -1) {
    state.follows.splice(index, 1);
    demoClearUnread(targetId, userId, 'follow', null);
  }
}

export function demoPostComments(postId: string): PostComment[] {
  return state.comments
    .filter((comment) => comment.postId === postId)
    .filter(
      (comment) =>
        comment.userId === state.user.id ||
        (!isHidden(comment.hiddenAt) &&
          !demoAuthorHidden(comment.userId) &&
          !demoBlocked(comment.userId)),
    )
    .map((comment) => ({
      id: comment.id,
      post_id: comment.postId,
      user_id: comment.userId,
      body: comment.body,
      display_name: comment.displayName,
      created_at: comment.createdAt,
      hidden_at: comment.hiddenAt,
    }));
}

export function demoCreatePostComment(userId: string, postId: string, body: string): PostComment {
  const text = commentBody(body);
  if (!text) throw new Error('Failed to create comment: comment body required');
  const post = state.posts.find((row) => row.id === postId);
  if (!post) throw new Error('Failed to create comment: post not found');
  const comment: DemoComment = {
    id: nextId('demo-comment'),
    postId,
    userId,
    body: text,
    displayName: demoAuthorName(userId),
    createdAt: new Date().toISOString(),
    hiddenAt: null,
  };
  state.comments.push(comment);
  post.comments_count += 1;
  if (post.user_id !== userId) {
    demoNotify(post.user_id, userId, 'comment', postId);
  }
  return {
    id: comment.id,
    post_id: postId,
    user_id: userId,
    body: text,
    display_name: comment.displayName,
    created_at: comment.createdAt,
  };
}

export function demoDeleteOwnPost(userId: string, postId: string): void {
  const post = state.posts.find((row) => row.id === postId && row.user_id === userId);
  if (!post) throw new Error('Failed to delete post: post not found');
  if (isVerdictKind(post.verdict) && isHidden(post.hidden_at)) {
    throw new Error('Failed to delete post: Hidden verdicts cannot be deleted');
  }
  state.posts = state.posts.filter((row) => row.id !== postId);
  state.likes = state.likes.filter((like) => like.postId !== postId);
  state.comments = state.comments.filter((comment) => comment.postId !== postId);
  state.notifications = state.notifications.map((note) =>
    note.postId === postId ? { ...note, postId: null } : note
  );
  for (const key of [...state.goVerdictNotices]) {
    if (key.endsWith(`|${postId}`)) state.goVerdictNotices.delete(key);
  }
}

export function demoDeletePostComment(userId: string, commentId: string): void {
  const comment = state.comments.find((row) => row.id === commentId && row.userId === userId);
  if (!comment) throw new Error('Failed to delete comment: comment not found');
  state.comments = state.comments.filter((row) => row.id !== commentId);
  const post = state.posts.find((row) => row.id === comment.postId);
  if (post) {
    post.comments_count = Math.max(0, post.comments_count - 1);
    demoClearUnread(post.user_id, userId, 'comment', comment.postId);
  }
}

export function demoMyPostLikes(userId: string): string[] {
  return state.likes.filter((like) => like.userId === userId).map((like) => like.postId);
}

export function demoRestaurantFavorites(userId: string): RestaurantFavorite[] {
  return state.favorites
    .filter((favorite) => favorite.userId === userId)
    .map((favorite) => ({
      restaurant_key: favorite.restaurant_key,
      restaurant_name: favorite.restaurant_name,
      created_at: favorite.created_at,
    }));
}

export function demoDishFavorites(userId: string): DishFavorite[] {
  return state.dishFavorites
    .filter((favorite) => favorite.userId === userId)
    .map((favorite) => ({
      city_key: favorite.city_key,
      restaurant_key: favorite.restaurant_key,
      item_key: favorite.item_key,
      item_name: favorite.item_name,
      restaurant_name: favorite.restaurant_name,
      city: favorite.city,
      created_at: favorite.created_at,
    }));
}

export function demoSetDishFavorite(
  userId: string,
  dish: { itemName: string; restaurantName: string; city: string },
  saved: boolean,
): void {
  const item = dish.itemName.trim().toLowerCase();
  const restaurant = restaurantKey(dish.restaurantName);
  const city = cityKey(dish.city);
  if (!item || !restaurant || !city) {
    throw new Error('Failed to update saved dish: Dish, restaurant, and city are required');
  }
  const index = state.dishFavorites.findIndex(
    (favorite) =>
      favorite.userId === userId &&
      favorite.item_key === item &&
      favorite.restaurant_key === restaurant &&
      favorite.city_key === city,
  );
  if (saved && index === -1) {
    state.dishFavorites.unshift({
      userId,
      city_key: city,
      restaurant_key: restaurant,
      item_key: item,
      item_name: clipText(dish.itemName.replace(/\s+/g, ' '), ITEM_NAME_MAX),
      restaurant_name: clipText(dish.restaurantName.replace(/\s+/g, ' '), RESTAURANT_NAME_MAX),
      city: clipText(dish.city.replace(/\s+/g, ' '), CITY_MAX),
      created_at: new Date().toISOString(),
    });
  } else if (!saved && index !== -1) {
    state.dishFavorites.splice(index, 1);
  }
}

export function demoSetRestaurantFavorite(userId: string, restaurantName: string, saved: boolean): void {
  const key = restaurantKey(restaurantName);
  if (key.length === 0) {
    throw new Error('Failed to update favorite: Restaurant name is required');
  }
  const index = state.favorites.findIndex(
    (favorite) => favorite.userId === userId && favorite.restaurant_key === key,
  );
  if (saved && index === -1) {
    state.favorites.unshift({
      userId,
      restaurant_key: key,
      restaurant_name: clipText(restaurantName.replace(/\s+/g, ' '), RESTAURANT_NAME_MAX),
      created_at: new Date().toISOString(),
    });
  } else if (!saved && index !== -1) {
    state.favorites.splice(index, 1);
  }
}

export function demoSetPostLike(userId: string, postId: string, liked: boolean): void {
  const post = state.posts.find((row) => row.id === postId);
  if (!post) throw new Error('Failed to update like: post not found');
  const index = state.likes.findIndex((like) => like.userId === userId && like.postId === postId);
  if (liked && index === -1) {
    state.likes.push({ userId, postId });
    post.likes_count += 1;
    if (post.user_id !== userId) demoNotify(post.user_id, userId, 'like', postId);
  } else if (!liked && index !== -1) {
    state.likes.splice(index, 1);
    post.likes_count = Math.max(0, post.likes_count - 1);
    demoClearUnread(post.user_id, userId, 'like', postId);
  }
}

const DEMO_EXPORT_DAILY_CAP = 3;
const DEMO_EXPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

function demoPublicDisplayName(userId: string): string | null {
  const person = demoPerson(userId);
  if (!person) return null;
  if (userId !== state.user.id && isHidden(person.hidden_at)) return null;
  const name = (person.display_name || person.username || '').trim();
  return name || null;
}

export function demoExport(userId: string): UserDataExport {
  if (userId !== state.user.id) {
    throw new Error('Failed to export user data: profile not found');
  }
  const now = Date.now();
  state.exportEvents = state.exportEvents.filter((stamp) => now - stamp < DEMO_EXPORT_WINDOW_MS);
  if (state.exportEvents.length >= DEMO_EXPORT_DAILY_CAP) {
    throw new Error('Failed to export user data: Too many exports. Try again later.');
  }
  state.exportEvents.push(now);

  const user = copyUser(state.user);
  const receipts = state.receipts.filter((receipt) => receipt.user_id === userId);
  const ids = new Set(receipts.map((receipt) => receipt.id));
  const notifications = demoNotifications(userId, 100);
  return {
    exported_at: new Date().toISOString(),
    user,
    receipts: receipts.map((receipt) => ({ ...receipt })),
    line_items: state.lineItems.filter((item) => ids.has(item.receipt_id)).map((item) => ({ ...item })),
    earned_badges: state.badges
      .filter((badge) => badge.earned && badge.earned_at)
      .map((badge) => ({ badge_id: badge.id, earned_at: badge.earned_at as string })),
    posts: state.posts.filter((post) => post.user_id === userId).map((post) => ({ ...post })),
    post_likes: state.likes
      .filter((like) => like.userId === userId)
      .map((like) => ({ post_id: like.postId })),
    notifications,
    notification_preferences: demoGetNotificationPreferences(userId),
    user_follows: state.follows
      .filter((follow) => follow.followerId === userId)
      .map((follow) => ({
        following_id: follow.followingId,
        created_at: follow.createdAt,
        following_display_name: demoPublicDisplayName(follow.followingId),
      })),
    post_comments: state.comments
      .filter((comment) => comment.userId === userId)
      .map((comment) => ({
        id: comment.id,
        post_id: comment.postId,
        user_id: comment.userId,
        body: comment.body,
        display_name: comment.displayName,
        created_at: comment.createdAt,
        hidden_at: comment.hiddenAt,
      })),
    dish_favorites: state.dishFavorites
      .filter((favorite) => favorite.userId === userId)
      .map((favorite) => ({
        city_key: favorite.city_key,
        restaurant_key: favorite.restaurant_key,
        item_key: favorite.item_key,
        item_name: favorite.item_name,
        restaurant_name: favorite.restaurant_name,
        city: favorite.city,
        created_at: favorite.created_at,
      })),
    saved_item_watch: [],
    restaurant_favorites: state.favorites
      .filter((favorite) => favorite.userId === userId)
      .map((favorite) => ({
        restaurant_key: favorite.restaurant_key,
        restaurant_name: favorite.restaurant_name,
        created_at: favorite.created_at,
      })),
    content_reports: state.reports
      .filter((report) => report.reporterId === userId)
      .map((report) => ({
        id: report.id,
        reporter_id: report.reporterId,
        target_type: report.targetType,
        target_id: report.targetId,
        reason: report.reason,
        note: report.note,
        status: report.status,
        reviewed_by: report.reviewedBy,
        reviewed_at: report.reviewedAt,
        created_at: report.createdAt,
      })),
    user_blocks: state.blocks
      .filter((block) => block.blockerId === userId)
      .map((block) => ({
        blocked_id: block.blockedId,
        created_at: block.createdAt,
        blocked_display_name: demoPublicDisplayName(block.blockedId),
      })),
    meal_ratings: state.ratings
      .filter((rating) => rating.user_id === userId)
      .map((rating) => ({
        id: rating.id,
        receipt_id: rating.receipt_id,
        line_item_id: rating.line_item_id,
        taste: rating.taste,
        quality: rating.quality,
        portion: rating.portion,
        would_order_again: rating.would_order_again,
        note: rating.note,
        score_excluded: false,
        created_at: rating.created_at,
        updated_at: rating.updated_at,
      })),
    monthly_budget: userId === state.user.id ? state.monthlyBudget : null,
    reviews: state.reviews
      .filter((review) => review.user_id === userId)
      .map((review) => ({ ...review })),
    tag_votes: state.itemTagVotes
      .filter((vote) => vote.user_id === userId)
      .map((vote) => ({ ...vote })),
    content_appeals: state.appeals
      .filter((appeal) => appeal.authorId === userId)
      .map(demoAppealRow),
    moderation_notices: notifications
      .filter((note) =>
        note.kind === 'content_hidden' ||
        note.kind === 'content_unhidden' ||
        note.kind === 'appeal_upheld' ||
        note.kind === 'appeal_restored' ||
        note.kind === 'moderation',
      )
      .map((note) => ({
        id: note.id,
        kind: note.kind,
        body: note.body ?? null,
        target_type: note.target_type ?? null,
        target_id: note.target_id ?? null,
        reason: note.reason ?? null,
        created_at: note.created_at,
        read_at: note.read_at,
      })),
  };
}

export function demoDeleteAccount(): void {
  const userId = state.user.id;
  const receiptIds = new Set(
    state.receipts.filter((receipt) => receipt.user_id === userId).map((receipt) => receipt.id)
  );
  const removedPostIds = new Set(
    state.posts.filter((post) => post.user_id === userId).map((post) => post.id)
  );
  state.receipts = state.receipts.filter((receipt) => receipt.user_id !== userId);
  state.lineItems = state.lineItems.filter((item) => !receiptIds.has(item.receipt_id));
  state.posts = state.posts.filter((post) => post.user_id !== userId);
  state.likes = state.likes.filter(
    (like) => like.userId !== userId && !removedPostIds.has(like.postId)
  );
  state.comments = state.comments.filter(
    (comment) => comment.userId !== userId && !removedPostIds.has(comment.postId)
  );
  state.follows = state.follows.filter(
    (follow) => follow.followerId !== userId && follow.followingId !== userId
  );
  state.notifications = state.notifications.filter(
    (note) => note.userId !== userId && note.actorId !== userId
  );
  state.notificationPreferences = defaultNotificationPreferences(userId);
  state.notificationDedupe = new Map<string, number>();
  state.favorites = state.favorites.filter((favorite) => favorite.userId !== userId);
  state.dishFavorites = state.dishFavorites.filter((favorite) => favorite.userId !== userId);
  state.reports = state.reports.filter((report) => report.reporterId !== userId);
  state.blocks = state.blocks.filter(
    (block) => block.blockerId !== userId && block.blockedId !== userId,
  );
  state.ratings = state.ratings.filter((rating) => rating.user_id !== userId);
  state.badges = state.badges.map((badge) => ({
    ...badge,
    earned: false,
    earned_at: undefined,
  }));
  state.user.total_scans = 0;
  state.user.best_value_score = 0;
  state.exportEvents = [];
}

export function demoDeleteReceipt(receiptId: string): void {
  const existing = state.receipts.find((receipt) => receipt.id === receiptId);
  if (!existing || existing.user_id !== state.user.id) {
    throw new Error('Failed to delete receipt: sample receipt not found');
  }
  state.receipts = state.receipts.filter((receipt) => receipt.id !== receiptId);
  state.lineItems = state.lineItems.filter((item) => item.receipt_id !== receiptId);
  state.ratings = state.ratings.filter((rating) => rating.receipt_id !== receiptId);
  const removedPosts = new Set(
    state.posts.filter((post) => post.receipt_id === receiptId).map((post) => post.id)
  );
  state.posts = state.posts.filter((post) => post.receipt_id !== receiptId);
  state.likes = state.likes.filter((like) => !removedPosts.has(like.postId));
  state.comments = state.comments.filter((comment) => !removedPosts.has(comment.postId));
  const scored = state.receipts.filter(
    (receipt) => receipt.user_id === state.user.id && receipt.total > 0
  );
  state.user.total_scans = scored.length;
  state.user.best_value_score = scored.reduce(
    (best, receipt) => Math.max(best, receipt.value_score),
    0
  );
}

export function demoSetReceiptImageHash(receiptId: string, imageHash: string): void {
  const receipt = state.receipts.find((row) => row.id === receiptId);
  if (!receipt || receipt.user_id !== state.user.id) return;
  receipt.image_hash = imageHash.trim().toLowerCase();
}

export function demoFindPossibleDuplicateReceipts(
  query: DuplicateReceiptQuery,
): PossibleDuplicateReceipt[] {
  const reviewed = query.receiptDate?.trim() ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(reviewed) ? reviewed : localDay(query.createdAt);
  const restaurant = restaurantKey(query.restaurantName);
  const city = cityKey(query.city);
  const hash = query.imageHash?.trim().toLowerCase() ?? '';
  const matches: PossibleDuplicateReceipt[] = [];

  for (const receipt of state.receipts) {
    if (receipt.user_id !== state.user.id) continue;
    if (!(receipt.total > 0)) continue;
    if (query.excludeReceiptId && receipt.id === query.excludeReceiptId) continue;

    const matchedDetails =
      !!day &&
      query.total > 0 &&
      restaurant.length > 0 &&
      restaurantKey(receipt.restaurant_name) === restaurant &&
      cityKey(receipt.location_city) === city &&
      receipt.total === query.total &&
      (receipt.receipt_date?.trim() || localDay(receipt.created_at)) === day;
    const matchedPhoto =
      hash.length > 0 &&
      typeof receipt.image_hash === 'string' &&
      receipt.image_hash === hash;
    if (!matchedDetails && !matchedPhoto) continue;

    matches.push({
      id: receipt.id,
      created_at: receipt.created_at,
      total: receipt.total,
      restaurant_name: receipt.restaurant_name,
      matched_rule: matchedDetails && matchedPhoto ? 'both' : matchedPhoto ? 'photo' : 'details',
    });
  }

  return matches
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, 5);
}

export function demoUpdateDraftReceipt(
  receiptId: string,
  userId: string,
  params: {
    restaurantName?: string;
    locationCity?: string;
    subtotal?: number;
    tax?: number;
    receiptDate?: string | null;
    rawOcrText?: string;
  },
): void {
  const receipt = state.receipts.find((row) => row.id === receiptId);
  if (!receipt || receipt.user_id !== userId || receipt.total > 0) {
    throw new Error('Failed to update draft receipt: not allowed');
  }
  if (params.restaurantName?.trim()) receipt.restaurant_name = params.restaurantName.trim();
  if (params.locationCity != null) receipt.location_city = params.locationCity.trim();
  if (params.subtotal != null && Number.isFinite(params.subtotal) && params.subtotal >= 0) {
    receipt.subtotal = params.subtotal;
  }
  if (params.tax != null && Number.isFinite(params.tax) && params.tax >= 0) {
    receipt.tax = params.tax;
  }
  if (params.receiptDate !== undefined) {
    receipt.receipt_date = params.receiptDate?.trim() ? params.receiptDate.trim() : null;
  }
  if (params.rawOcrText != null) receipt.raw_ocr_text = params.rawOcrText;
}

export function demoCreateDraftReceipt(userId: string, imageUri?: string, ocrText?: string): string {
  const id = nextId('demo-draft');
  state.receipts.unshift({
    id,
    user_id: userId,
    restaurant_name: DRAFT_RESTAURANT_NAME,
    subtotal: 0,
    tax: 0,
    total: 0,
    total_calories: 0,
    calories_per_dollar: 0,
    value_score: 0,
    image_url: imageUri,
    raw_ocr_text: ocrText || '',
    created_at: new Date().toISOString(),
  });
  return id;
}

export function demoReplaceLineItems(
  receiptId: string,
  rows: Array<{
    id?: string;
    receipt_id: string;
    item_name: string;
    price: number;
    quantity: number;
    calories: number | null;
    protein_g?: number | null;
    carbs_g?: number | null;
    fat_g?: number | null;
    matched_confidence?: number | null;
  }>
): LineItem[] {
  const receipt = state.receipts.find((row) => row.id === receiptId);
  if (!receipt || receipt.user_id !== state.user.id || !(receipt.total > 0)) {
    throw new Error('Failed to save line items: not allowed');
  }
  const previous = state.lineItems.filter((item) => item.receipt_id === receiptId);
  const matches = new Map<number, string>();
  const used = new Set<string>();

  rows.forEach((row, index) => {
    const match = row.id
      ? previous.find((item) => item.id === row.id && !used.has(item.id))
      : undefined;
    if (match) {
      matches.set(index, match.id);
      used.add(match.id);
    }
  });
  rows.forEach((row, index) => {
    if (row.id) return;
    const match = previous.find(
      (item) => !used.has(item.id) && itemKey(item.item_name) === itemKey(row.item_name),
    );
    if (match) {
      matches.set(index, match.id);
      used.add(match.id);
    }
  });

  state.lineItems = state.lineItems.filter((item) => item.receipt_id !== receiptId);
  const created = rows.length === 0 ? [] : demoInsertLineItems(receiptId, rows);
  const replaced = created.map((item, index) => {
    const previousId = matches.get(index);
    return previousId ? { ...item, id: previousId } : item;
  });
  const createdIds = new Set(created.map((item) => item.id));
  state.lineItems = [
    ...state.lineItems.filter((item) => !createdIds.has(item.id)),
    ...replaced.map((item) => ({ ...item })),
  ];

  state.ratings = state.ratings.flatMap((rating) => {
    if (rating.receipt_id !== receiptId || rating.line_item_id == null) return [rating];
    const item = replaced.find((row) => row.id === rating.line_item_id);
    return item ? [{ ...rating, item_key: itemKey(item.item_name) }] : [];
  });
  return replaced;
}

export function demoInsertLineItems(
  receiptId: string,
  rows: Array<{
    receipt_id: string;
    item_name: string;
    price: number;
    quantity: number;
    calories: number | null;
    protein_g?: number | null;
    carbs_g?: number | null;
    fat_g?: number | null;
    matched_confidence?: number | null;
  }>
): LineItem[] {
  const created = rows.map((row) => {
    const item: LineItem = {
      id: nextId('demo-li'),
      receipt_id: receiptId,
      item_name: row.item_name,
      price: row.price,
      quantity: row.quantity,
      calories: row.calories ?? undefined,
      protein_g: row.protein_g ?? undefined,
      carbs_g: row.carbs_g ?? undefined,
      fat_g: row.fat_g ?? undefined,
      matched_confidence: row.matched_confidence ?? undefined,
    };
    state.lineItems.push(item);
    return { ...item };
  });
  return created;
}

const DEMO_HIDE_THRESHOLD = 3;

function demoTargetOwner(targetType: ContentReportTarget, targetId: string): string | null {
  if (targetType === 'post') {
    return state.posts.find((post) => post.id === targetId)?.user_id ?? null;
  }
  if (targetType === 'comment') {
    return state.comments.find((comment) => comment.id === targetId)?.userId ?? null;
  }
  if (targetType === 'review') {
    return state.reviews.find((review) => review.id === targetId)?.user_id ?? null;
  }
  return demoPerson(targetId)?.id ?? null;
}

function demoTargetReason(targetType: ContentReportTarget, targetId: string): ContentReportReason | null {
  const match = state.reports.find(
    (report) => report.targetType === targetType && report.targetId === targetId,
  );
  return match?.reason ?? null;
}

function demoBlockedPair(left: string, right: string): boolean {
  if (left === right) return false;
  return state.blocks.some(
    (block) =>
      (block.blockerId === left && block.blockedId === right) ||
      (block.blockerId === right && block.blockedId === left),
  );
}

function demoRecordAction(
  action: ModerationActionKind,
  targetType: ModerationActionTarget,
  targetId: string,
  reason: string | null,
  actorId: string | null,
): void {
  state.moderationActions.unshift({
    id: nextId('demo-action'),
    actorId,
    action,
    targetType,
    targetId,
    reason,
    createdAt: new Date().toISOString(),
    automatic: actorId == null,
    actorDeleted: false,
  });
}

function demoNotifyAuthor(
  targetType: ContentReportTarget,
  targetId: string,
  hidden: boolean,
): void {
  if (targetType !== 'post' && targetType !== 'comment' && targetType !== 'review') return;
  const owner = demoTargetOwner(targetType, targetId);
  if (!owner) return;
  const kind = hidden ? 'content_hidden' : 'content_unhidden';
  const key = `${owner}:${targetType}:${targetId}`;
  if (state.noticeState[key] === kind) return;
  const actorId = state.isModerator ? state.user.id : owner;
  if (demoBlockedPair(owner, actorId)) return;
  const post = targetType === 'post' ? state.posts.find((row) => row.id === targetId) : undefined;
  const review = targetType === 'review' ? state.reviews.find((row) => row.id === targetId) : undefined;
  const reason = demoTargetReason(targetType, targetId);
  state.notifications.unshift({
    id: nextId('demo-note'),
    userId: owner,
    actorId,
    kind,
    postId: targetType === 'post' ? targetId : null,
    createdAt: new Date().toISOString(),
    readAt: null,
    restaurantName: review?.restaurant_name ?? post?.restaurant_name ?? null,
    city: review?.city ?? post?.city ?? null,
    body: hiddenNoticeCopy({
      targetType,
      hidden,
      reason,
      restaurantName: review?.restaurant_name ?? post?.restaurant_name ?? null,
      verdict: post?.verdict === 'go' || post?.verdict === 'avoid' ? post.verdict : null,
    }),
    targetType,
    targetId,
    reason: hidden ? reason : null,
  });
  state.noticeState[key] = kind;
}

function demoSetHidden(
  targetType: ContentReportTarget,
  targetId: string,
  hidden: boolean,
  options: { log?: boolean; notify?: boolean } = {},
): void {
  const wasHidden = demoTargetHidden(targetType, targetId);
  const hiddenAt = hidden ? new Date().toISOString() : null;
  if (targetType === 'post') {
    const post = state.posts.find((row) => row.id === targetId);
    if (post) post.hidden_at = hidden ? post.hidden_at ?? hiddenAt : null;
  } else if (targetType === 'comment') {
    const comment = state.comments.find((row) => row.id === targetId);
    if (comment) comment.hiddenAt = hidden ? comment.hiddenAt ?? hiddenAt : null;
  } else if (targetType === 'review') {
    const review = state.reviews.find((row) => row.id === targetId);
    if (review) review.hidden_at = hidden ? review.hidden_at ?? hiddenAt : null;
  } else {
    const person = demoPerson(targetId);
    if (person) person.hidden_at = hidden ? person.hidden_at ?? hiddenAt : null;
  }
  if (wasHidden === hidden) return;
  const actorId = state.isModerator ? state.user.id : null;
  const reason = demoTargetReason(targetType, targetId);
  if (options.log !== false) {
    demoRecordAction(hidden ? 'hide' : 'unhide', targetType, targetId, reason, actorId);
  }
  if (options.notify !== false) demoNotifyAuthor(targetType, targetId, hidden);
}

function demoRequireModerator(): void {
  if (!state.isModerator) {
    throw new Error('permission denied');
  }
}

export function demoSubmitReport(input: {
  reporterId: string;
  targetType: ContentReportTarget;
  targetId: string;
  reason: ContentReportReason;
  note: string | null;
}): ContentReport {
  const owner = demoTargetOwner(input.targetType, input.targetId);
  if (!owner) throw new Error('Failed to submit report: Report target not found');
  if (owner === input.reporterId) {
    throw new Error('Failed to submit report: Cannot report your own content');
  }
  const duplicate = state.reports.some(
    (report) =>
      report.reporterId === input.reporterId &&
      report.targetType === input.targetType &&
      report.targetId === input.targetId &&
      report.status === 'open',
  );
  if (duplicate) throw new Error('Failed to submit report: duplicate report');
  const report: DemoReport = {
    id: nextId('demo-report'),
    reporterId: input.reporterId,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason,
    note: input.note,
    status: 'open',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date().toISOString(),
  };
  state.reports.unshift(report);
  const openReporters = new Set(
    state.reports
      .filter(
        (row) =>
          row.targetType === input.targetType &&
          row.targetId === input.targetId &&
          row.status === 'open',
      )
      .map((row) => row.reporterId),
  );
  if (openReporters.size >= DEMO_HIDE_THRESHOLD) {
    demoSetHidden(input.targetType, input.targetId, true);
  }
  return {
    id: report.id,
    reporter_id: report.reporterId,
    target_type: report.targetType,
    target_id: report.targetId,
    reason: report.reason,
    note: report.note,
    status: report.status,
    reviewed_by: report.reviewedBy,
    reviewed_at: report.reviewedAt,
    created_at: report.createdAt,
  };
}

function demoTargetPreview(targetType: ContentReportTarget, targetId: string): string | null {
  if (targetType === 'post') {
    return state.posts.find((post) => post.id === targetId)?.caption ?? 'Shared a score';
  }
  if (targetType === 'comment') {
    return state.comments.find((comment) => comment.id === targetId)?.body ?? null;
  }
  if (targetType === 'review') {
    const review = state.reviews.find((row) => row.id === targetId);
    return review ? review.body || review.restaurant_name : null;
  }
  const person = demoPerson(targetId);
  return person?.display_name || person?.username || null;
}

function demoTargetHidden(targetType: ContentReportTarget, targetId: string): boolean {
  if (targetType === 'post') {
    return isHidden(state.posts.find((post) => post.id === targetId)?.hidden_at);
  }
  if (targetType === 'comment') {
    return isHidden(state.comments.find((comment) => comment.id === targetId)?.hiddenAt);
  }
  if (targetType === 'review') {
    return isHidden(state.reviews.find((review) => review.id === targetId)?.hidden_at);
  }
  return isHidden(demoPerson(targetId)?.hidden_at);
}

export function demoListOpenReports(limit: number, offset: number): OpenReportGroup[] {
  demoRequireModerator();
  const groups = new Map<string, OpenReportGroup>();
  for (const report of state.reports.filter((row) => row.status === 'open')) {
    const key = `${report.targetType}:${report.targetId}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        target_type: report.targetType,
        target_id: report.targetId,
        report_count: 1,
        reasons: [report.reason],
        latest_at: report.createdAt,
        hidden: demoTargetHidden(report.targetType, report.targetId),
        preview: demoTargetPreview(report.targetType, report.targetId),
        author_id: demoTargetOwner(report.targetType, report.targetId),
      });
    } else {
      existing.report_count += 1;
      if (!existing.reasons.includes(report.reason)) existing.reasons.push(report.reason);
      if (report.createdAt > existing.latest_at) existing.latest_at = report.createdAt;
    }
  }
  return [...groups.values()]
    .sort((left, right) => (left.latest_at < right.latest_at ? 1 : -1))
    .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit));
}

export function demoHideTarget(targetType: ContentReportTarget, targetId: string): void {
  demoRequireModerator();
  if (!demoTargetOwner(targetType, targetId)) {
    throw new Error('Failed to hide content: Report target not found');
  }
  demoSetHidden(targetType, targetId, true);
}

export function demoUnhideTarget(targetType: ContentReportTarget, targetId: string): void {
  demoRequireModerator();
  if (!demoTargetOwner(targetType, targetId)) {
    throw new Error('Failed to unhide content: Report target not found');
  }
  demoSetHidden(targetType, targetId, false);
}

function demoReviewReports(
  targetType: ContentReportTarget,
  targetId: string,
  status: 'actioned' | 'dismissed',
): void {
  demoRequireModerator();
  const reviewedAt = new Date().toISOString();
  state.reports = state.reports.map((report) =>
    report.targetType === targetType && report.targetId === targetId && report.status === 'open'
      ? { ...report, status, reviewedBy: state.user.id, reviewedAt }
      : report,
  );
  if (status === 'actioned') demoSetHidden(targetType, targetId, true);
}

export function demoDismissReports(targetType: ContentReportTarget, targetId: string): void {
  demoReviewReports(targetType, targetId, 'dismissed');
}

export function demoActionReports(targetType: ContentReportTarget, targetId: string): void {
  demoReviewReports(targetType, targetId, 'actioned');
}

function demoAppealRow(row: DemoAppeal): ContentAppeal {
  return {
    id: row.id,
    author_id: row.authorId,
    target_type: row.targetType,
    target_id: row.targetId,
    reason: row.reason,
    status: row.status,
    decision_note: row.decisionNote,
    decided_by: row.decidedBy,
    decided_at: row.decidedAt,
    created_at: row.createdAt,
  };
}

export function demoSubmitAppeal(input: {
  targetType: AppealTarget;
  targetId: string;
  reason: string;
}): ContentAppeal {
  const owner = demoTargetOwner(input.targetType, input.targetId);
  if (!owner) throw new Error('Could not send the appeal: Report target not found');
  if (owner !== state.user.id) throw new Error('Could not send the appeal: You can only appeal your own content');
  if (!demoTargetHidden(input.targetType, input.targetId)) {
    throw new Error('Could not send the appeal: Only hidden content can be appealed');
  }
  if (
    state.appeals.some(
      (row) =>
        row.authorId === state.user.id &&
        row.targetType === input.targetType &&
        row.targetId === input.targetId,
    )
  ) {
    throw new Error('You already appealed this item');
  }
  const recent = state.appeals.filter(
    (row) => row.authorId === state.user.id && Date.now() - Date.parse(row.createdAt) < 60 * 60 * 1000,
  );
  if (recent.length >= 5) throw new Error('Too many writes. Try again later.');
  const row: DemoAppeal = {
    id: nextId('demo-appeal'),
    authorId: state.user.id,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason,
    status: 'open',
    decisionNote: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: new Date().toISOString(),
  };
  state.appeals.unshift(row);
  return demoAppealRow(row);
}

export function demoListOwnAppeals(): ContentAppeal[] {
  return state.appeals.filter((row) => row.authorId === state.user.id).map(demoAppealRow);
}

export function demoListOpenAppeals(limit: number, offset: number): OpenAppealGroup[] {
  demoRequireModerator();
  return state.appeals
    .filter((row) => row.status === 'open')
    .sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1))
    .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit))
    .map((row) => {
      const reports = state.reports.filter(
        (report) => report.targetType === row.targetType && report.targetId === row.targetId,
      );
      return {
        id: row.id,
        author_id: row.authorId,
        target_type: row.targetType,
        target_id: row.targetId,
        reason: row.reason,
        created_at: row.createdAt,
        preview: demoTargetPreview(row.targetType, row.targetId),
        report_count: reports.length,
        reports: reports.map((report) => ({
          reason: report.reason,
          note: report.note,
          status: report.status,
          created_at: report.createdAt,
        })),
        hidden: demoTargetHidden(row.targetType, row.targetId),
      };
    });
}

export function demoDecideAppeal(
  appealId: string,
  decision: 'upheld' | 'restored',
  note: string | null,
): void {
  demoRequireModerator();
  const appeal = state.appeals.find((row) => row.id === appealId);
  if (!appeal) throw new Error('Could not save the appeal decision: Appeal not found');
  if (appeal.status !== 'open') throw new Error('Could not save the appeal decision: Appeal already decided');
  appeal.status = decision;
  appeal.decisionNote = note;
  appeal.decidedBy = state.user.id;
  appeal.decidedAt = new Date().toISOString();
  if (decision === 'restored') {
    demoSetHidden(appeal.targetType, appeal.targetId, false, { notify: false });
  }
  demoRecordAction(
    decision === 'restored' ? 'appeal_restore' : 'appeal_uphold',
    'appeal',
    appeal.id,
    note ?? appeal.reason,
    state.user.id,
  );
  if (!demoBlockedPair(appeal.authorId, state.user.id)) {
    const post = appeal.targetType === 'post' ? state.posts.find((row) => row.id === appeal.targetId) : undefined;
    const review =
      appeal.targetType === 'review' ? state.reviews.find((row) => row.id === appeal.targetId) : undefined;
    state.notifications.unshift({
      id: nextId('demo-note'),
      userId: appeal.authorId,
      actorId: state.user.id,
      kind: decision === 'restored' ? 'appeal_restored' : 'appeal_upheld',
      postId: appeal.targetType === 'post' ? appeal.targetId : null,
      createdAt: new Date().toISOString(),
      readAt: null,
      body: appealDecisionCopy({
        targetType: appeal.targetType,
        restored: decision === 'restored',
        restaurantName: review?.restaurant_name ?? post?.restaurant_name ?? null,
        verdict: post?.verdict === 'go' || post?.verdict === 'avoid' ? post.verdict : null,
        note,
      }),
      targetType: appeal.targetType,
      targetId: appeal.targetId,
      reason: null,
    });
  }
}

export function demoListModerationActions(
  action: ModerationActionKind | null,
  targetType: ModerationActionTarget | null,
  limit: number,
  offset: number,
): ModerationAction[] {
  demoRequireModerator();
  return state.moderationActions
    .filter((row) => (action ? row.action === action : true))
    .filter((row) => (targetType ? row.targetType === targetType : true))
    .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit))
    .map((row) => {
      const preview =
        row.targetType === 'appeal'
          ? state.appeals.find((appeal) => appeal.id === row.targetId)
          : null;
      const previewType = preview?.targetType ?? (row.targetType === 'appeal' ? null : row.targetType);
      const previewId = preview?.targetId ?? row.targetId;
      const review =
        previewType === 'review' ? state.reviews.find((item) => item.id === previewId) : undefined;
      const post = previewType === 'post' ? state.posts.find((item) => item.id === previewId) : undefined;
      return {
        id: row.id,
        actor_id: row.actorId,
        actor_name: row.actorId ? demoActorName(row.actorId) : null,
        automatic: row.automatic,
        actor_deleted: row.actorDeleted,
        action: row.action,
        target_type: row.targetType,
        target_id: row.targetId,
        target_preview:
          previewType === 'post' || previewType === 'comment' || previewType === 'review'
            ? demoTargetPreview(previewType, previewId)
            : row.targetType === 'user'
              ? demoPerson(row.targetId)?.display_name ?? null
              : row.targetType === 'score_flag'
                ? state.scoreFlags.find((flag) => flag.id === row.targetId)?.restaurant_name ?? null
                : null,
        target_author_id:
          previewType === 'post' || previewType === 'comment' || previewType === 'review'
            ? demoTargetOwner(previewType, previewId)
            : row.targetType === 'user'
              ? row.targetId
              : preview?.authorId ?? null,
        restaurant_name:
          review?.restaurant_name ??
          post?.restaurant_name ??
          (row.targetType === 'score_flag'
            ? state.scoreFlags.find((flag) => flag.id === row.targetId)?.restaurant_name ?? null
            : null),
        restaurant_city:
          review?.city ??
          post?.city ??
          (row.targetType === 'score_flag'
            ? state.scoreFlags.find((flag) => flag.id === row.targetId)?.city ?? null
            : null),
        target_available:
          row.targetType === 'appeal'
            ? Boolean(preview)
            : row.targetType === 'user'
              ? Boolean(demoPerson(row.targetId))
              : row.targetType === 'score_flag'
                ? state.scoreFlags.some((flag) => flag.id === row.targetId)
                : previewType === 'post' || previewType === 'comment' || previewType === 'review'
                  ? Boolean(demoTargetOwner(previewType, previewId))
                  : false,
        reason: row.reason,
        created_at: row.createdAt,
      };
    });
}

function utcDayOffset(daysAgo: number, now: Date = new Date()): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
  return day.toISOString().slice(0, 10);
}

export function demoGetOpsHealth(days: OpsHealthPeriod = 7): OpsHealth {
  demoRequireModerator();
  const span = days === 1 ? 1 : days;
  const errors = Array.from({ length: span }, (_, index) => ({
    day: utcDayOffset(span - 1 - index),
    count: 2 + ((index * 3) % 5),
  }));
  const scans = Array.from({ length: span }, (_, index) => ({
    day: utcDayOffset(span - 1 - index),
    fresh_scans: 18 + ((index * 4) % 11),
    cached_scans: 6 + (index % 4),
    refunded_scans: index % 3,
    users_at_limit: index % 2,
  }));
  const exports = Array.from({ length: span }, (_, index) => ({
    day: utcDayOffset(span - 1 - index),
    count: index % 4,
  }));
  const pendingFlags = state.scoreFlags.filter((flag) => flag.status === 'pending').length;
  const openAppeals = state.appeals.filter((appeal) => appeal.status === 'open').length;
  return {
    days,
    errors_by_day: errors,
    top_errors: [
      { fingerprint: 'demo-network', message: 'Network request failed', count: 14 },
      { fingerprint: 'demo-scan', message: 'Scan timed out', count: 6 },
      { fingerprint: 'demo-quota', message: 'Daily scan limit reached', count: 3 },
    ],
    scans_by_day: scans,
    global_scans_today: 412,
    global_scan_cap: 2000,
    open_reports: demoListOpenReports(50, 0).length,
    pending_appeals: openAppeals,
    pending_score_flags: pendingFlags,
    auto_hidden_items: 4,
    exports_by_day: exports,
    last_cleanup_app_errors: `${utcDayOffset(1)}T03:00:00.000Z`,
    last_cleanup_read_notifications: `${utcDayOffset(1)}T03:15:00.000Z`,
    last_refresh_bitter_scores: `${utcDayOffset(0)}T12:00:00.000Z`,
    score_refresh_dirty_cities: 0,
    score_refresh_stale: false,
    scan_prompt_tokens: 1800 * span,
    scan_completion_tokens: 220 * span,
    scan_total_tokens: 2020 * span,
    estimated_scan_cost_usd: Math.round(0.0006 * 18 * span * 1_000_000) / 1_000_000,
    precheck_passed: state.precheck.pass,
    precheck_warned: state.precheck.warn,
    precheck_overridden: state.precheck.override,
    precheck_retaken: state.precheck.retake,
  };
}

export function demoRecordScanPrecheck(outcome: 'pass' | 'warn' | 'override' | 'retake'): void {
  state.precheck[outcome] += 1;
}

export function demoListOpenScoreFlags(limit: number, offset: number): OpenScoreFlag[] {
  demoRequireModerator();
  return state.scoreFlags
    .filter((flag) => flag.status === 'pending')
    .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit))
    .map((flag) => ({
      id: flag.id,
      restaurant_key: flag.restaurant_key,
      city_key: flag.city_key,
      restaurant_name: flag.restaurant_name,
      city: flag.city,
      rating_count: flag.rating_count,
      window_started_at: flag.window_started_at,
      created_at: flag.created_at,
    }));
}

export function demoReviewScoreFlag(flagId: string, decision: 'cleared' | 'confirmed'): void {
  demoRequireModerator();
  const flag = state.scoreFlags.find((row) => row.id === flagId && row.status === 'pending');
  if (!flag) throw new Error('Score flag not found');
  flag.status = decision;
  state.moderationActions.unshift({
    id: nextId('demo-action'),
    actorId: state.user.id,
    action: decision === 'cleared' ? 'score_clear' : 'score_confirm',
    targetType: 'score_flag',
    targetId: flagId,
    reason: decision === 'cleared' ? 'Cleared rating burst' : 'Confirmed rating burst',
    createdAt: new Date().toISOString(),
    automatic: false,
    actorDeleted: false,
  });
}

export function demoMyBlocks(userId: string): string[] {
  return state.blocks.filter((block) => block.blockerId === userId).map((block) => block.blockedId);
}

export function demoSetBlock(userId: string, targetId: string, blocked: boolean): void {
  if (userId === targetId) throw new Error('Failed to update block: cannot block yourself');
  const index = state.blocks.findIndex(
    (block) => block.blockerId === userId && block.blockedId === targetId,
  );
  if (blocked && index === -1) {
    state.blocks.push({
      blockerId: userId,
      blockedId: targetId,
      createdAt: new Date().toISOString(),
    });
  } else if (!blocked && index !== -1) {
    state.blocks.splice(index, 1);
  }
}

function demoPersonAccount(userId: string): { createdAt: string; scoredReceiptCount: number } {
  const person = demoPerson(userId);
  const scoredReceiptCount = state.receipts.filter(
    (receipt) => receipt.user_id === userId && Number(receipt.total) > 0,
  ).length;
  return {
    createdAt: person?.created_at ?? new Date().toISOString(),
    scoredReceiptCount,
  };
}

function demoScoreWriteAllowed(
  userId: string,
  kind: 'rating' | 'verdict',
  place: string,
  dailyCap: number,
  weeklyCap: number,
  dailyMessage: string,
  weeklyMessage: string,
): void {
  const now = Date.now();
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const recent = state.scoreWrites.filter((row) => row.userId === userId && row.kind === kind);
  const daily = recent.filter((row) => Date.parse(row.createdAt) >= dayStart.getTime()).length;
  if (daily >= dailyCap) throw new Error(dailyMessage);
  const weekly = recent.filter(
    (row) => row.restaurantKey === place && now - Date.parse(row.createdAt) < 7 * 24 * 60 * 60 * 1000,
  ).length;
  if (weekly >= weeklyCap) throw new Error(weeklyMessage);
}

function demoRecordScoreWrite(userId: string, kind: 'rating' | 'verdict', place: string): void {
  state.scoreWrites.push({
    userId,
    kind,
    restaurantKey: place,
    createdAt: new Date().toISOString(),
  });
}

function demoRatingVisible(authorId: string): boolean {
  if (authorId === state.user.id) return true;
  return !demoAuthorHidden(authorId) && !demoBlocked(authorId);
}

function demoRatingsForRestaurant(restaurantName: string, city?: string): MealRating[] {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  return state.ratings.filter((rating) => {
    if (rating.restaurant_key !== key) return false;
    if (cityMatch && rating.city_key !== cityMatch) return false;
    return demoRatingVisible(rating.user_id);
  });
}

export function demoFetchReceiptRatings(receiptId: string, userId: string): MealRating[] {
  return state.ratings
    .filter((rating) => rating.receipt_id === receiptId && rating.user_id === userId)
    .map((rating) => ({ ...rating }));
}

export function demoSaveMealRating(input: {
  userId: string;
  receiptId: string;
  lineItemId: string | null;
  taste: number | null;
  quality: number | null;
  portion: number | null;
  would_order_again: boolean | null;
  note: string | null;
}): MealRating {
  const receipt = state.receipts.find((row) => row.id === input.receiptId);
  if (!receipt || receipt.user_id !== input.userId) {
    throw new Error('Failed to save rating: You can only rate your own receipt');
  }
  if (!(receipt.total > 0)) {
    throw new Error('Failed to save rating: Save the receipt before rating it');
  }
  let item: string | null = null;
  if (input.lineItemId) {
    const line = state.lineItems.find((row) => row.id === input.lineItemId);
    if (!line || line.receipt_id !== input.receiptId) {
      throw new Error('Failed to save rating: Line item does not belong to this receipt');
    }
    item = itemKey(line.item_name);
  }
  const now = new Date().toISOString();
  const existing = state.ratings.find((rating) =>
    input.lineItemId
      ? rating.user_id === input.userId && rating.line_item_id === input.lineItemId
      : rating.user_id === input.userId &&
        rating.receipt_id === input.receiptId &&
        rating.line_item_id == null,
  );
  if (existing) {
    existing.taste = input.taste;
    existing.quality = input.quality;
    existing.portion = input.portion;
    existing.would_order_again = input.would_order_again;
    existing.note = input.note;
    existing.restaurant_key = restaurantKey(receipt.restaurant_name);
    existing.city_key = cityKey(receipt.location_city);
    existing.item_key = item;
    existing.updated_at = now;
    return { ...existing };
  }
  demoScoreWriteAllowed(
    input.userId,
    'rating',
    restaurantKey(receipt.restaurant_name),
    SCORE_RATING_DAILY_CAP,
    SCORE_RATING_WEEKLY_RESTAURANT_CAP,
    DAILY_RATING_LIMIT_MESSAGE,
    WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE,
  );
  const saved: MealRating = {
    id: nextId('demo-rate'),
    user_id: input.userId,
    receipt_id: input.receiptId,
    line_item_id: input.lineItemId,
    restaurant_key: restaurantKey(receipt.restaurant_name),
    city_key: cityKey(receipt.location_city),
    item_key: item,
    taste: input.taste,
    quality: input.quality,
    portion: input.portion,
    would_order_again: input.would_order_again,
    note: input.note,
    created_at: now,
    updated_at: now,
  };
  state.ratings.push(saved);
  demoRecordScoreWrite(input.userId, 'rating', saved.restaurant_key);
  return { ...saved };
}

export function demoFetchRestaurantRatingSummary(
  restaurantName: string,
  city?: string,
): RatingSummary {
  return summarizeMealRatings(demoRatingsForRestaurant(restaurantName, city));
}

function demoBitterTables(): { restaurants: BitterScore[]; items: BitterScore[] } {
  const visibleReceipts = state.receipts.filter(
    (receipt) => Number(receipt.total) > 0 && !demoAuthorHidden(receipt.user_id),
  );
  const visibleIds = new Set(visibleReceipts.map((receipt) => receipt.id));
  return computeBitterScoreTables({
    receipts: visibleReceipts.map((receipt) => {
      const account = demoPersonAccount(receipt.user_id);
      return {
        id: receipt.id,
        userId: receipt.user_id,
        restaurantName: receipt.restaurant_name,
        city: receipt.location_city ?? null,
        total: Number(receipt.total) || 0,
        caloriesPerDollar: Number(receipt.calories_per_dollar) || 0,
        createdAt: receipt.created_at,
        weight: bitterReceiptWeight(
          {
            scoreBacked: receipt.score_backed === true,
            total: Number(receipt.total) || 0,
          },
          account,
        ),
      };
    }),
    lineItems: state.lineItems
      .filter((item) => visibleIds.has(item.receipt_id))
      .map((item) => ({
        receiptId: item.receipt_id,
        itemName: item.item_name,
        price: Number(item.price) || 0,
        calories: item.calories ?? null,
      })),
    ratings: state.ratings
      .filter((rating) => !demoAuthorHidden(rating.user_id))
      .map((rating) => {
        const receipt = state.receipts.find((row) => row.id === rating.receipt_id);
        const account = demoPersonAccount(rating.user_id);
        return {
          userId: rating.user_id,
          restaurantKey: rating.restaurant_key,
          cityKey: rating.city_key,
          itemKey: rating.item_key,
          taste: rating.taste,
          quality: rating.quality,
          portion: rating.portion,
          wouldOrderAgain: rating.would_order_again,
          createdAt: rating.created_at,
          weight: bitterReceiptWeight(
            {
              scoreBacked: receipt?.score_backed === true,
              total: Number(receipt?.total) || 0,
            },
            account,
          ),
        };
      }),
  });
}

export function demoFetchRestaurantBitterScore(
  restaurantName: string,
  city?: string | null,
): BitterScore | null {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  return (
    demoBitterTables().restaurants.find(
      (row) => row.restaurantKey === key && (!cityMatch || row.cityKey === cityMatch),
    ) ?? null
  );
}

export function demoFetchItemBitterScores(
  restaurantName: string,
  city?: string | null,
): BitterScore[] {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  return demoBitterTables().items.filter(
    (row) => row.restaurantKey === key && (!cityMatch || row.cityKey === cityMatch),
  );
}

export function demoFetchCityBitterScores(city?: string | null): BitterScore[] {
  const cityMatch = cityKey(city);
  return demoBitterTables().restaurants.filter((row) => !cityMatch || row.cityKey === cityMatch);
}

export function demoListNearbyRestaurants(
  latitude: number,
  longitude: number,
  radiusKm: number,
  limit: number,
): Array<{
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  score: number | null;
  band: BitterScore['band'] | null;
  confidence: BitterScore['confidence'] | null;
  sampleCount: number;
  signal: 'go' | 'avoid' | null;
}> {
  const scores = new Map(
    demoBitterTables().restaurants.map((row) => [`${row.restaurantKey}|${row.cityKey}`, row]),
  );
  const rows = demoRestaurantSpots()
    .flatMap((spot) => {
      if (spot.location_lat == null || spot.location_lng == null) return [];
      const distanceKm = haversineKm(latitude, longitude, spot.location_lat, spot.location_lng);
      if (distanceKm > radiusKm) return [];
      const key = restaurantKey(spot.restaurant_name);
      const city = cityKey(spot.location_city);
      const score = scores.get(`${key}|${city}`) ?? null;
      const sampleCount = score?.sampleCount ?? 0;
      const signal =
        score
        && score.score >= 60
        && sampleCount >= 5
        && (score.confidence === 'med' || score.confidence === 'high')
          ? 'go'
          : score
            && score.band === 'bitter'
            && sampleCount >= 5
            && (score.confidence === 'med' || score.confidence === 'high')
            ? 'avoid'
            : null;
      return [{
        restaurantKey: key,
        cityKey: city,
        restaurantName: spot.restaurant_name,
        city: spot.location_city ?? '',
        latitude: spot.location_lat,
        longitude: spot.location_lng,
        distanceKm: Math.round(distanceKm * 100) / 100,
        score: score?.score ?? null,
        band: score?.band ?? null,
        confidence: score?.confidence ?? null,
        sampleCount,
        signal: signal as 'go' | 'avoid' | null,
      }];
    })
    .sort((left, right) => left.distanceKm - right.distanceKm || left.restaurantName.localeCompare(right.restaurantName));
  return rows.slice(0, Math.max(1, Math.min(limit, 50)));
}

function demoReviewCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const review of state.reviews) {
    if (isHidden(review.hidden_at) || demoAuthorHidden(review.user_id)) continue;
    const key = `${review.restaurant_key}|${cityKey(review.city)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function demoBitterWeeks(): BitterWeekSnapshot[] {
  const weeks = sparklineWeekStarts();
  const current = utcWeekStart();
  const rows: BitterWeekSnapshot[] = [];
  const weeklySwing = [-14, -8, 6, 12, -10, 3, 9, 0];
  for (const score of demoBitterTables().restaurants) {
    for (const weekStart of weeks) {
      const weekIndex = weeks.indexOf(weekStart);
      let value = Math.max(0, Math.min(100, score.score + (weeklySwing[weekIndex] ?? 0)));
      if (score.restaurantKey === 'fading tacos (sample)' && weekStart !== current) {
        value = Math.min(100, score.score + 22 + (weeklySwing[weekIndex] ?? 0));
      }
      if (weekStart === current) value = score.score;
      rows.push({
        restaurantKey: score.restaurantKey,
        cityKey: score.cityKey,
        weekStart,
        score: value,
        band: score.band,
        sampleCount: score.sampleCount,
      });
    }
  }
  return rows;
}

export function demoFetchDiscoverCities(): DiscoverCity[] {
  const cities = new Map<string, string>();
  for (const score of demoBitterTables().restaurants) {
    if (!score.cityKey) continue;
    if (!cities.has(score.cityKey)) cities.set(score.cityKey, score.city || score.cityKey);
  }
  return [...cities.entries()]
    .map(([key, city]) => ({ cityKey: key, city }))
    .sort((left, right) => left.city.localeCompare(right.city));
}

export function demoFetchDiscoverLists(
  city?: string | null,
): Record<DiscoverListKind, DiscoverRestaurant[]> {
  return buildDiscoverLists(demoBitterTables().restaurants, {
    city,
    reviewCounts: demoReviewCounts(),
    snapshots: demoBitterWeeks(),
  });
}

export function demoSearchCityRestaurants(
  city: string | null | undefined,
  query: string,
  options: { limit?: number; offset?: number } = {},
): DiscoverRestaurant[] {
  const cityMatch = cityKey(city);
  const needle = query.trim().toLowerCase();
  if (!cityMatch || !needle) return [];
  const lists = demoFetchDiscoverLists(city);
  const seen = new Set<string>();
  const rows: DiscoverRestaurant[] = [];
  const snapshots = demoBitterWeeks();
  const reviewCounts = demoReviewCounts();
  for (const score of demoBitterTables().restaurants) {
    if (score.cityKey !== cityMatch) continue;
    if (!score.restaurantName.toLowerCase().includes(needle)) continue;
    if (seen.has(score.restaurantKey)) continue;
    seen.add(score.restaurantKey);
    const fromList = [...lists.go_now, ...lists.hidden_gems, ...lists.slipping, ...lists.avoid].find(
      (row) => row.restaurantKey === score.restaurantKey,
    );
    rows.push(
      fromList ?? {
        restaurantKey: score.restaurantKey,
        cityKey: score.cityKey,
        restaurantName: score.restaurantName,
        city: score.city,
        score: score.score,
        band: score.band,
        confidence: score.confidence,
        sampleCount: score.sampleCount,
        reviewCount: reviewCounts.get(`${score.restaurantKey}|${score.cityKey}`) ?? 0,
        scoreDelta: null,
        sparkline: snapshots
          .filter(
            (snap) =>
              snap.restaurantKey === score.restaurantKey && snap.cityKey === score.cityKey,
          )
          .map((snap) => snap.score),
      },
    );
  }
  rows.sort((left, right) => left.restaurantName.localeCompare(right.restaurantName));
  const limit = options.limit ?? DISCOVER_SEARCH_PAGE_SIZE;
  const offset = options.offset ?? 0;
  return rows.slice(offset, offset + limit);
}

export function demoSearchCityDishes(
  city: string | null | undefined,
  query: string,
  options: DishSearchFilters & { limit?: number; cursor?: DishSearchCursor | null } = {},
): DishSearchHit[] {
  const scores = new Map(
    demoBitterTables().items.map((row) => [
      `${row.cityKey}|${row.restaurantKey}|${row.itemKey ?? ''}`,
      row.score,
    ]),
  );
  const tallies = new Map(
    state.itemTagTallies
      .filter((row) => row.tag === 'vegetarian')
      .map((row) => [`${row.restaurant_name}|${itemKey(row.item_name)}`, row]),
  );
  const samples: DishSearchSample[] = [];
  for (const item of state.lineItems) {
    const receipt = state.receipts.find((row) => row.id === item.receipt_id);
    if (!receipt || Number(receipt.total) <= 0) continue;
    const restaurant = restaurantKey(receipt.restaurant_name);
    const dish = itemKey(item.item_name);
    const tally = tallies.get(`${restaurant}|${dish}`);
    samples.push({
      itemName: item.item_name,
      restaurantName: receipt.restaurant_name,
      city: receipt.location_city ?? '',
      price: Number(item.price) || 0,
      calories: item.calories ?? null,
      seenAt: receipt.created_at,
      userId: receipt.user_id,
      vegetarianUp: tally?.up_votes ?? 0,
      vegetarianDown: tally?.down_votes ?? 0,
      score: scores.get(`${cityKey(receipt.location_city)}|${restaurant}|${dish}`),
      hidden: demoAuthorHidden(receipt.user_id),
      blocked: demoBlocked(receipt.user_id),
    });
  }
  const matchDiet = options.matchDiet === true && dietUsesVegetarianTags(state.user.dietary_preferences);
  const hits = aggregateDishSearchHits(samples, {
    city: city ?? '',
    query,
    filters: { ...options, matchDiet },
  });
  return pageDishSearchHits(hits, {
    limit: options.limit,
    cursor: options.cursor,
    sort: options.sort,
  });
}

export function demoFetchDishDetail(
  city: string,
  restaurant: string,
  item: string,
): DishDetail | null {
  const samples: DishDetailSample[] = [];
  for (const line of state.lineItems) {
    const receipt = state.receipts.find((row) => row.id === line.receipt_id);
    if (!receipt || Number(receipt.total) <= 0) continue;
    samples.push({
      itemName: line.item_name,
      restaurantName: receipt.restaurant_name,
      city: receipt.location_city ?? '',
      price: Number(line.price) || 0,
      calories: line.calories ?? null,
      seenAt: receipt.created_at,
      userId: receipt.user_id,
      hidden: demoAuthorHidden(receipt.user_id),
      blocked: demoBlocked(receipt.user_id),
    });
  }
  const ratings: DishDetailRating[] = state.ratings
    .filter((rating) => rating.item_key)
    .map((rating) => ({
      userId: rating.user_id,
      itemKey: rating.item_key ?? '',
      restaurantKey: rating.restaurant_key,
      cityKey: rating.city_key,
      taste: rating.taste,
      quality: rating.quality,
      portion: rating.portion,
      wouldOrderAgain: rating.would_order_again,
      createdAt: rating.created_at,
      hidden: demoAuthorHidden(rating.user_id),
      blocked: demoBlocked(rating.user_id),
      scoreExcluded: false,
    }));
  const tagVotes: DishDetailTagVote[] = [];
  for (const tally of state.itemTagTallies) {
    for (let index = 0; index < tally.up_votes; index += 1) {
      tagVotes.push({
        userId: `demo-tag-up-${tally.id}-${index}`,
        itemName: tally.item_name,
        restaurantName: tally.restaurant_name,
        tag: tally.tag,
        vote: 1,
      });
    }
    for (let index = 0; index < tally.down_votes; index += 1) {
      tagVotes.push({
        userId: `demo-tag-down-${tally.id}-${index}`,
        itemName: tally.item_name,
        restaurantName: tally.restaurant_name,
        tag: tally.tag,
        vote: -1,
      });
    }
  }
  const items = demoBitterTables().items;
  const current = items.find(
    (row) =>
      row.cityKey === cityKey(city) &&
      row.restaurantKey === restaurantKey(restaurant) &&
      row.itemKey === itemKey(item),
  );
  const similarPool: DishSimilarHit[] = items
    .filter(
      (row) =>
        row.cityKey === cityKey(city) &&
        dishNamesClose(row.itemKey ?? '', item) &&
        !(row.restaurantKey === restaurantKey(restaurant) && row.itemKey === itemKey(item)),
    )
    .map((row) => {
      const perUser = new Map<string, number>();
      const hitSamples = samples
        .filter(
          (sample) =>
            !sample.hidden &&
            !sample.blocked &&
            cityKey(sample.city) === row.cityKey &&
            restaurantKey(sample.restaurantName) === row.restaurantKey &&
            itemKey(sample.itemName) === (row.itemKey ?? ''),
        )
        .sort((left, right) => right.seenAt.localeCompare(left.seenAt))
        .filter((sample) => {
          const count = (perUser.get(sample.userId) ?? 0) + 1;
          perUser.set(sample.userId, count);
          return count <= BITTER_USER_RECEIPT_CAP;
        });
      const prices = hitSamples.map((sample) => sample.price).filter((price) => price > 0);
      const calories = hitSamples
        .map((sample) => sample.calories)
        .filter((value): value is number => value != null);
      const typicalPrice =
        prices.length === 0
          ? null
          : [...prices].sort((left, right) => left - right)[Math.floor(prices.length / 2)] ?? null;
      const typicalCalories =
        calories.length === 0
          ? null
          : Math.round(
              [...calories].sort((left, right) => left - right)[Math.floor(calories.length / 2)] ?? 0,
            );
      return {
        itemKey: row.itemKey ?? '',
        itemName: row.itemKey ?? '',
        restaurantKey: row.restaurantKey,
        restaurantName: row.restaurantName,
        cityKey: row.cityKey,
        city: row.city,
        typicalPrice,
        typicalCalories,
        caloriesPerDollar:
          typicalPrice != null && typicalPrice > 0 && typicalCalories != null
            ? typicalCalories / typicalPrice
            : null,
        score: row.score,
        band: row.band,
        sampleCount: hitSamples.length,
      };
    });
  const history: DishBitterWeek[] = current
    ? [7, 6, 5, 4, 3, 2, 1, 0].map((weeksAgo) => ({
        weekStart: utcWeekStart(new Date(daysAgo(weeksAgo * 7))),
        score: Math.max(0, Math.min(100, current.score - weeksAgo)),
        band: current.band,
        sampleCount: current.sampleCount,
      }))
    : [];
  return aggregateDishDetail({
    city,
    restaurant,
    item,
    samples,
    ratings,
    tagVotes,
    hideWhenEmpty: state.blocks.some((block) => block.blockerId === state.user.id),
    bitterScore: current?.score ?? null,
    bitterBand: current?.band ?? null,
    bitterConfidence: current?.confidence ?? null,
    bitterHistory: history,
    similarPool,
  });
}

export function demoFetchRestaurantBitterWeeks(
  restaurantName: string,
  city?: string | null,
): BitterWeekSnapshot[] {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  return demoBitterWeeks().filter(
    (row) => row.restaurantKey === key && (!cityMatch || row.cityKey === cityMatch),
  );
}

function demoMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  }
  return sorted[mid] ?? null;
}

function demoVisibleReceipts(restaurantName: string, city: string): Receipt[] {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  const newest = state.receipts
    .filter((receipt) => {
      if (!(Number(receipt.total) > 0)) return false;
      if (restaurantKey(receipt.restaurant_name) !== key) return false;
      if (cityKey(receipt.location_city) !== cityMatch) return false;
      if (demoAuthorHidden(receipt.user_id) || demoBlocked(receipt.user_id)) return false;
      return true;
    })
    .sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
  const kept: Receipt[] = [];
  const perUser = new Map<string, number>();
  for (const receipt of newest) {
    const count = (perUser.get(receipt.user_id) ?? 0) + 1;
    if (count > BITTER_USER_RECEIPT_CAP) continue;
    perUser.set(receipt.user_id, count);
    kept.push(receipt);
  }
  return kept;
}

export function demoCompareRestaurants(refs: CompareRestaurantRef[]): RestaurantCompareResult {
  const restaurants: ComparedRestaurant[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const id = compareRestaurantId(ref.restaurantName, ref.city);
    if (seen.has(id) || !restaurantKey(ref.restaurantName) || !cityKey(ref.city)) continue;
    seen.add(id);
    const score = demoFetchRestaurantBitterScore(ref.restaurantName, ref.city);
    const receipts = demoVisibleReceipts(ref.restaurantName, ref.city);
    const totals = receipts.map((receipt) => Number(receipt.total)).filter((value) => value > 0);
    const calories = receipts.reduce((sum, receipt) => sum + (Number(receipt.total_calories) || 0), 0);
    const spend = totals.reduce((sum, value) => sum + value, 0);
    const weeks = demoFetchRestaurantBitterWeeks(ref.restaurantName, ref.city);
    const sparkline = sparklineFromSnapshots(
      weeks,
      restaurantKey(ref.restaurantName),
      cityKey(ref.city),
      new Date(),
    );
    const fourWeeksAgo = weeks.find((week) => week.weekStart === sparklineWeekStarts()[3]);
    restaurants.push({
      restaurantKey: restaurantKey(ref.restaurantName),
      cityKey: cityKey(ref.city),
      restaurantName: score?.restaurantName ?? ref.restaurantName,
      city: score?.city || ref.city,
      score: score?.score ?? null,
      band: score?.band ?? null,
      bandLabel: score?.bandLabel ?? null,
      confidence: score?.confidence ?? null,
      sampleCount: score?.sampleCount ?? 0,
      tasteScore: score?.components.taste ?? null,
      qualityScore: score?.components.quality ?? null,
      valueScore: score?.components.value ?? null,
      typicalPrice: receipts.length >= DISH_SEARCH_MIN_SAMPLES ? demoMedian(totals) : null,
      caloriesPerDollar:
        receipts.length >= DISH_SEARCH_MIN_SAMPLES && spend > 0
          ? Math.round((calories / spend) * 10) / 10
          : null,
      pricedSampleCount: receipts.length,
      scoreDelta:
        score?.score != null && fourWeeksAgo
          ? Math.round((score.score - fourWeeksAgo.score) * 10) / 10
          : null,
      sparkline,
    });
    if (restaurants.length >= 3) break;
  }

  const dishMap = new Map<string, ComparedSharedDish>();
  for (const restaurant of restaurants) {
    const receipts = demoVisibleReceipts(restaurant.restaurantName, restaurant.city);
    const receiptIds = new Set(receipts.map((receipt) => receipt.id));
    const lines = state.lineItems.filter((line) => receiptIds.has(line.receipt_id));
    const grouped = new Map<string, { name: string; prices: number[]; calories: number[] }>();
    const perUserItem = new Map<string, number>();
    for (const line of lines) {
      const receipt = receipts.find((row) => row.id === line.receipt_id);
      if (!receipt) continue;
      const dish = itemKey(line.item_name);
      if (!dish) continue;
      const capKey = `${receipt.user_id}|${dish}`;
      const count = (perUserItem.get(capKey) ?? 0) + 1;
      if (count > BITTER_USER_RECEIPT_CAP) continue;
      perUserItem.set(capKey, count);
      const current = grouped.get(dish) ?? { name: line.item_name, prices: [], calories: [] };
      if (Number(line.price) > 0) current.prices.push(Number(line.price));
      if (line.calories != null) current.calories.push(line.calories);
      grouped.set(dish, current);
    }
    for (const [dish, sample] of grouped) {
      if (sample.prices.length < 2) continue;
      const typicalPrice = demoMedian(sample.prices);
      const typicalCalories =
        sample.calories.length === 0 ? null : Math.round(demoMedian(sample.calories) ?? 0);
      const itemScore = demoFetchItemBitterScores(restaurant.restaurantName, restaurant.city).find(
        (row) => row.itemKey === dish,
      );
      const spot: ComparedDishSpot = {
        restaurantKey: restaurant.restaurantKey,
        cityKey: restaurant.cityKey,
        typicalPrice,
        typicalCalories,
        caloriesPerDollar:
          typicalPrice != null && typicalPrice > 0 && typicalCalories != null
            ? Math.round((typicalCalories / typicalPrice) * 10) / 10
            : null,
        score: itemScore?.score ?? null,
        band: itemScore?.band ?? null,
        bandLabel: itemScore?.bandLabel ?? null,
        confidence: itemScore?.confidence ?? null,
        sampleCount: sample.prices.length,
      };
      const existing = dishMap.get(dish);
      if (existing) existing.spots.push(spot);
      else dishMap.set(dish, { itemKey: dish, itemName: sample.name, spots: [spot] });
    }
  }

  const sharedDishes = [...dishMap.values()]
    .filter((dish) => dish.spots.length >= 2)
    .sort((left, right) => right.spots.length - left.spots.length || left.itemName.localeCompare(right.itemName))
    .slice(0, COMPARE_SHARED_DISH_LIMIT);

  return { restaurants, sharedDishes };
}

export function demoFetchItemRatingSummaries(
  restaurantName: string,
  city?: string,
): ItemRatingSummary[] {
  const grouped = new Map<string, MealRating[]>();
  for (const rating of demoRatingsForRestaurant(restaurantName, city)) {
    if (!rating.item_key) continue;
    const list = grouped.get(rating.item_key) ?? [];
    list.push(rating);
    grouped.set(rating.item_key, list);
  }
  return [...grouped.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, rows]) => ({ itemKey: key, ...summarizeMealRatings(rows) }));
}

function asRestaurantVerdict(post: Post): RestaurantVerdict | null {
  if (!isVerdictKind(post.verdict) || !post.restaurant_key) return null;
  return {
    id: post.id,
    user_id: post.user_id,
    receipt_id: post.receipt_id ?? null,
    verdict: post.verdict,
    caption: post.caption ?? null,
    restaurant_key: post.restaurant_key,
    city_key: post.city_key ?? '',
    restaurant_name: post.restaurant_name ?? post.restaurant_key,
    city: post.city ?? '',
    hidden_at: post.hidden_at ?? null,
    created_at: post.created_at,
    updated_at: post.updated_at ?? post.created_at,
  };
}

function demoVisibleVerdict(post: Post): boolean {
  if (!isVerdictKind(post.verdict)) return false;
  if (isHidden(post.hidden_at) || demoAuthorHidden(post.user_id) || demoBlocked(post.user_id)) {
    return false;
  }
  return true;
}

function demoNotifyGoVerdict(actorId: string, post: Post): void {
  if (post.verdict !== 'go' || !post.city_key) return;
  if (demoAuthorHidden(actorId) || isHidden(post.hidden_at)) return;
  const followers = state.follows
    .filter((follow) => follow.followingId === actorId && follow.followerId !== actorId)
    .slice()
    .sort((left, right) => (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0))
    .slice(0, GO_VERDICT_NOTIFY_FANOUT);
  for (const follow of followers) {
    const follower = demoPerson(follow.followerId);
    if (!follower || cityKey(follower.city) !== post.city_key) continue;
    if (demoAuthorHidden(follow.followerId)) continue;
    const blocked =
      state.blocks.some(
        (block) =>
          (block.blockerId === follow.followerId && block.blockedId === actorId) ||
          (block.blockerId === actorId && block.blockedId === follow.followerId),
      );
    if (blocked) continue;
    // One alert per follower per verdict, even if the unread alert was
    // cleared by switching to Avoid and back to Go.
    const noticeKey = `${follow.followerId}|${post.id}`;
    if (state.goVerdictNotices.has(noticeKey)) continue;
    state.goVerdictNotices.add(noticeKey);
    demoNotify(follow.followerId, actorId, 'go_verdict', post.id);
  }
}

function demoClearGoVerdictNotes(postId: string): void {
  state.notifications = state.notifications.filter(
    (note) => !(note.kind === 'go_verdict' && note.postId === postId && note.readAt == null),
  );
}

export function demoFetchOwnRestaurantVerdict(
  userId: string,
  restaurantName: string,
  city?: string | null,
): RestaurantVerdict | null {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  const post = state.posts.find(
    (row) =>
      row.user_id === userId &&
      isVerdictKind(row.verdict) &&
      row.restaurant_key === key &&
      (row.city_key ?? '') === cityMatch,
  );
  return post ? asRestaurantVerdict(post) : null;
}

export function demoSaveRestaurantVerdict(input: {
  userId: string;
  verdict: VerdictKind;
  note?: string | null;
  receiptId?: string | null;
  restaurantName?: string | null;
  city?: string | null;
}): RestaurantVerdict {
  if (!isVerdictKind(input.verdict)) {
    throw new Error('Failed to save verdict: pick Go or Avoid');
  }
  let restaurantName = (input.restaurantName ?? '').trim();
  let city = (input.city ?? '').trim();
  let receiptId = input.receiptId ?? null;
  if (receiptId) {
    const receipt = state.receipts.find((row) => row.id === receiptId);
    if (!receipt) throw new Error('Failed to save verdict: Receipt not found');
    if (receipt.user_id !== input.userId) {
      throw new Error('Failed to save verdict: You can only post a verdict from your own receipt');
    }
    if (!(receipt.total > 0)) {
      throw new Error('Failed to save verdict: Save the receipt before posting a verdict');
    }
    restaurantName = receipt.restaurant_name;
    city = receipt.location_city ?? '';
  }
  const key = restaurantKey(restaurantName);
  if (key.length < 2) throw new Error('Failed to save verdict: Restaurant is required');
  const cityMatch = cityKey(city);
  const note = verdictNote(input.note);
  const existing = state.posts.find(
    (row) =>
      row.user_id === input.userId &&
      isVerdictKind(row.verdict) &&
      row.restaurant_key === key &&
      (row.city_key ?? '') === cityMatch,
  );
  const now = new Date().toISOString();
  if (existing) {
    const wasGo = existing.verdict === 'go';
    existing.verdict = input.verdict;
    existing.caption = note ?? undefined;
    existing.updated_at = now;
    if (wasGo && input.verdict !== 'go') demoClearGoVerdictNotes(existing.id);
    if (!wasGo && input.verdict === 'go') demoNotifyGoVerdict(input.userId, existing);
    const saved = asRestaurantVerdict(existing);
    if (!saved) throw new Error('Failed to save verdict: verdict not saved');
    return saved;
  }
  demoScoreWriteAllowed(
    input.userId,
    'verdict',
    key,
    SCORE_VERDICT_DAILY_CAP,
    SCORE_VERDICT_WEEKLY_RESTAURANT_CAP,
    DAILY_VERDICT_LIMIT_MESSAGE,
    WEEKLY_RESTAURANT_VERDICT_LIMIT_MESSAGE,
  );
  const post: Post = {
    id: nextId('demo-verdict'),
    user_id: input.userId,
    receipt_id: receiptId ?? undefined,
    caption: note ?? undefined,
    likes_count: 0,
    comments_count: 0,
    created_at: now,
    updated_at: now,
    verdict: input.verdict,
    restaurant_key: key,
    city_key: cityMatch,
    restaurant_name: restaurantName,
    city,
  };
  state.posts.unshift(post);
  demoRecordScoreWrite(input.userId, 'verdict', key);
  if (input.verdict === 'go') demoNotifyGoVerdict(input.userId, post);
  const saved = asRestaurantVerdict(post);
  if (!saved) throw new Error('Failed to save verdict: verdict not saved');
  return saved;
}

export function demoFetchRestaurantVerdictTally(
  restaurantName: string,
  city?: string | null,
): VerdictTally {
  const key = restaurantKey(restaurantName);
  const cityMatch = cityKey(city);
  const rows = state.posts
    .filter(demoVisibleVerdict)
    .filter((post) => post.restaurant_key === key)
    .filter((post) => !cityMatch || post.city_key === cityMatch)
    .map((post) => ({ verdict: post.verdict as VerdictKind }));
  return tallyVerdicts(rows);
}

export function demoFetchFriendsGoPicks(city?: string | null): FriendsGoPick[] {
  const cityMatch = cityKey(city);
  const following = new Set(
    state.follows
      .filter((follow) => follow.followerId === state.user.id)
      .map((follow) => follow.followingId),
  );
  const cutoff = Date.now() - FRIENDS_PICKS_DAYS * 24 * 60 * 60 * 1000;
  const grouped = new Map<string, FriendsGoPick>();
  for (const post of state.posts) {
    if (post.verdict !== 'go' || !following.has(post.user_id) || !demoVisibleVerdict(post)) continue;
    if (cityMatch && post.city_key !== cityMatch) continue;
    const seen = Date.parse(post.updated_at ?? post.created_at);
    if (!Number.isFinite(seen) || seen < cutoff) continue;
    const groupKey = `${post.restaurant_key}|${post.city_key ?? ''}`;
    const current = grouped.get(groupKey);
    if (!current) {
      grouped.set(groupKey, {
        restaurantKey: post.restaurant_key ?? '',
        cityKey: post.city_key ?? '',
        restaurantName: post.restaurant_name ?? post.restaurant_key ?? '',
        city: post.city ?? '',
        goCount: 1,
        latestAt: post.updated_at ?? post.created_at,
      });
    } else {
      current.goCount += 1;
      if ((post.updated_at ?? post.created_at) > current.latestAt) {
        current.latestAt = post.updated_at ?? post.created_at;
      }
    }
  }
  return [...grouped.values()].sort((left, right) =>
    left.latestAt < right.latestAt ? 1 : left.latestAt > right.latestAt ? -1 : 0,
  );
}

export function demoFetchItemTagContext(
  restaurantName: string,
  lineItems: Array<{ id: string; itemName: string }>,
  userId?: string,
): { tags: ItemTag[]; tallies: ItemTagTally[]; votes: ItemTagVote[] } {
  const ids = new Set(lineItems.map((item) => item.id));
  const names = new Set(lineItems.map((item) => item.itemName.trim().toLowerCase()));
  const restaurant = restaurantKey(restaurantName);
  return {
    tags: state.itemTags.filter((tag) => ids.has(tag.line_item_id)),
    tallies: state.itemTagTallies.filter(
      (row) => row.restaurant_name === restaurant && names.has(row.item_name),
    ),
    votes: userId
      ? state.itemTagVotes.filter(
          (row) =>
            row.user_id === userId &&
            row.restaurant_name === restaurant &&
            names.has(row.item_name),
        )
      : [],
  };
}

export function demoCreateItemTag(lineItemId: string, tag: string): ItemTag {
  const normalized = tag.trim().toLowerCase();
  const existing = state.itemTags.find(
    (row) => row.line_item_id === lineItemId && row.tag === normalized,
  );
  if (existing) return existing;
  state.seq += 1;
  const created: ItemTag = {
    id: `demo-tag-${state.seq}`,
    line_item_id: lineItemId,
    tag: normalized,
    up_votes: 0,
    down_votes: 0,
    created_at: new Date().toISOString(),
  };
  state.itemTags.push(created);
  return created;
}

export function demoSetItemTagVote(input: {
  userId: string;
  restaurantName: string;
  itemName: string;
  tag: string;
  vote: number;
}): void {
  const restaurant = restaurantKey(input.restaurantName);
  const itemName = input.itemName.trim().toLowerCase();
  const tag = input.tag.trim().toLowerCase();
  state.itemTagVotes = state.itemTagVotes.filter(
    (row) =>
      !(
        row.user_id === input.userId &&
        row.restaurant_name === restaurant &&
        row.item_name === itemName &&
        row.tag === tag
      ),
  );
  if (input.vote === 0) return;
  state.seq += 1;
  state.itemTagVotes.push({
    id: `demo-vote-${state.seq}`,
    user_id: input.userId,
    item_name: itemName,
    restaurant_name: restaurant,
    tag,
    vote: input.vote,
  });
}

const DEMO_SCAN_USED_KEY = 'biteback-demo-scans-used';

function demoScanFailRequested(): boolean {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('biteback-demo-scan-fail') === '1') {
      return true;
    }
  } catch {
    // Demo still returns the canned receipt when storage is unavailable.
  }
  return false;
}

function demoScanDateCheckRequested(): boolean {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('biteback-demo-scan-date-check') === '1') {
      return true;
    }
  } catch {
    // Demo still returns the canned receipt when storage is unavailable.
  }
  return false;
}

function demoScanLowConfidenceRequested(): boolean {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('biteback-demo-scan-low-confidence') === '1') {
      return true;
    }
  } catch {
    // Demo still returns the canned receipt when storage is unavailable.
  }
  return false;
}

function demoScansUsed(): number {
  try {
    if (typeof sessionStorage === 'undefined') return 2;
    const raw = sessionStorage.getItem(DEMO_SCAN_USED_KEY);
    const parsed = raw ? Number(raw) : 2;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 2;
  } catch {
    return 2;
  }
}

export function demoFetchScanQuota(): {
  scansUsed: number;
  scansRemaining: number;
  dailyCap: number;
  tier: 'free' | 'premium';
} {
  const used = demoScansUsed();
  const dailyCap = 10;
  return {
    scansUsed: used,
    scansRemaining: Math.max(dailyCap - used, 0),
    dailyCap,
    tier: 'free',
  };
}

export function demoScanReceipt(imageUri: string, receiptId?: string | null): ParsedReceipt {
  void imageUri;
  const quota = demoFetchScanQuota();
  if (quota.scansRemaining <= 0) {
    return {
      restaurantName: '',
      city: '',
      date: null,
      items: [],
      subtotal: null,
      tax: null,
      tip: null,
      total: null,
      rawText: '',
      scanError: 'limit',
      scanMessage: scanFallbackMessage('limit', quota.tier, quota.dailyCap),
      scanTier: quota.tier,
      scanQuota: quota,
      consistency: null,
      discount: null,
      extractionConfidence: null,
      extractionWarning: null,
      retakeRecommended: null,
      dateNeedsConfirm: null,
    };
  }
  if (demoScanFailRequested()) {
    return {
      restaurantName: '',
      city: '',
      date: null,
      items: [],
      subtotal: null,
      tax: null,
      tip: null,
      total: null,
      rawText: '',
      scanError: 'unreadable',
      scanMessage: scanFallbackMessage('unreadable'),
      scanTier: 'free',
      scanQuota: quota,
      consistency: null,
      discount: null,
      extractionConfidence: null,
      extractionWarning: null,
      retakeRecommended: null,
      dateNeedsConfirm: null,
    };
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DEMO_SCAN_USED_KEY, String(quota.scansUsed + 1));
    }
  } catch {
    // Remaining count is display-only in demo mode.
  }
  if (receiptId) {
    const receipt = state.receipts.find((row) => row.id === receiptId);
    if (receipt) receipt.score_backed = true;
  }
  return {
    restaurantName: 'Sample Grill',
    city: 'Austin',
    date: '2026-12-28',
    items: [
      { name: 'Demo Burger', price: 9, quantity: 1, calories: 800 },
      { name: 'Demo Fries', price: 4, quantity: 1, calories: 320 },
    ],
    subtotal: 13,
    tax: 1,
    tip: 2,
    total: 16,
    rawText: '',
    scanError: null,
    scanMessage: null,
    scanTier: 'free',
    scanQuota: demoFetchScanQuota(),
    consistency: 'consistent',
    discount: null,
    taxIncluded: false,
    extractionConfidence: demoScanLowConfidenceRequested() ? 'low' : 'high',
    extractionWarning: demoScanLowConfidenceRequested()
      ? 'This photo looks faded, blurry, or tilted. Check the items, or retake the photo.'
      : null,
    retakeRecommended: demoScanLowConfidenceRequested(),
    dateNeedsConfirm: demoScanDateCheckRequested(),
  };
}

export function demoNutritionData(itemName: string): {
  calories: number;
  description: string;
  fdcId: number;
  confidence: string;
  estimated: boolean;
} | null {
  const name = itemName.trim().toLowerCase();
  if (!name) return null;
  if (name.includes('burger')) {
    return { calories: 800, description: 'Hamburger, NFS', fdcId: 2706920, confidence: 'high', estimated: true };
  }
  if (name.includes('fries')) {
    return { calories: 320, description: 'Potato, french fries, from fresh', fdcId: 2709458, confidence: 'high', estimated: true };
  }
  if (name.includes('taco')) {
    return { calories: 170, description: 'Taco, NFS', fdcId: 2708614, confidence: 'medium', estimated: true };
  }
  return null;
}

function demoReceiptBacked(receipt: Receipt): boolean {
  return receipt.score_backed !== false;
}

export function demoFetchCityProgress(city: string): CityProgress {
  const match = cityKey(city);
  const visible = state.receipts.filter((receipt) => {
    if (!(Number(receipt.total) > 0)) return false;
    if (cityKey(receipt.location_city) !== match) return false;
    if (demoAuthorHidden(receipt.user_id) || demoBlocked(receipt.user_id)) return false;
    return true;
  });
  const backed = visible.filter(demoReceiptBacked);
  const diners = new Set(visible.map((receipt) => receipt.user_id));
  const restaurants = new Set(visible.map((receipt) => restaurantKey(receipt.restaurant_name)));
  const qualifying = demoBitterTables().restaurants.filter(
    (row) =>
      row.cityKey === match &&
      row.sampleCount >= 5 &&
      (row.confidence === 'med' || row.confidence === 'high'),
  ).length;
  const fallbackPool = new Map<string, { city: string; scans: number; diners: Set<string> }>();
  for (const receipt of state.receipts) {
    if (!(Number(receipt.total) > 0) || !demoReceiptBacked(receipt)) continue;
    if (demoAuthorHidden(receipt.user_id) || demoBlocked(receipt.user_id)) continue;
    const key = cityKey(receipt.location_city);
    if (!key || key === match) continue;
    if (receipt.country && state.user.country && receipt.country !== state.user.country) continue;
    const current = fallbackPool.get(key) ?? {
      city: receipt.location_city?.trim() || key,
      scans: 0,
      diners: new Set<string>(),
    };
    current.scans += 1;
    current.diners.add(receipt.user_id);
    fallbackPool.set(key, current);
  }
  return cityProgressFromCounts({
    city: city.trim(),
    country: state.user.country ?? null,
    scanCount: visible.length,
    backedScanCount: backed.length,
    unbackedScanCount: visible.length - backed.length,
    dinerCount: diners.size,
    restaurantCount: restaurants.size,
    qualifyingRestaurants: qualifying,
    goAvoidUnlocked: qualifying > 0,
    fallbackCities: rankFallbackCities(
      [...fallbackPool.entries()].map(([key, row]) => ({
        city: row.city,
        cityKey: key,
        scanCount: row.scans,
        dinerCount: row.diners.size,
      })),
      city,
    ),
    editorPicks: qualifying > 0 ? [] : demoListEditorPicks(city),
  });
}

export function demoListEditorPicks(city: string): EditorPick[] {
  const match = cityKey(city);
  if (!match) return [];
  const country = state.user.country ?? '';
  return state.editorPicks
    .filter((pick) => pick.cityKey === match && (pick.country || '') === country)
    .map((pick) => ({
      id: pick.id,
      city: pick.city,
      cityKey: pick.cityKey,
      restaurantName: pick.restaurantName,
      note: pick.note,
    }));
}

export function demoUpsertEditorPick(city: string, restaurantName: string, note: string): string {
  if (!state.isModerator) throw new Error('Moderator access required');
  const cityName = city.trim();
  const name = restaurantName.trim();
  const clipped = clipEditorNote(note);
  if (!cityName || !name || !clipped) throw new Error('City, restaurant, and note are required');
  const key = cityKey(cityName);
  const country = state.user.country ?? '';
  const existing = state.editorPicks.find(
    (pick) =>
      pick.cityKey === key &&
      (pick.country || '') === country &&
      restaurantKey(pick.restaurantName) === restaurantKey(name),
  );
  if (existing) {
    existing.city = cityName;
    existing.restaurantName = name;
    existing.note = clipped;
    return existing.id;
  }
  state.seq += 1;
  const id = `demo-editor-${state.seq}`;
  state.editorPicks.unshift({
    id,
    city: cityName,
    cityKey: key,
    country,
    restaurantName: name,
    note: clipped,
  });
  return id;
}

export function demoDeleteEditorPick(id: string): void {
  if (!state.isModerator) throw new Error('Moderator access required');
  state.editorPicks = state.editorPicks.filter((pick) => pick.id !== id);
}
