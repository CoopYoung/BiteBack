export interface DietaryPreferences {
  vegan: boolean;
  vegetarian: boolean;
  keto: boolean;
  allergies: string[];
}

export interface User {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  city?: string;
  /** ISO 3166-1 alpha-2. Public-safe, same as city. */
  country?: string | null;
  dietary_preferences?: DietaryPreferences | null;
  total_scans: number;
  best_value_score: number;
  leaderboard_rank?: number;
  is_premium: boolean;
  hidden_at?: string | null;
  /** IANA time zone for the diner's local calendar day. Private to the owner. */
  time_zone?: string | null;
  /** When the diner finished or skipped first-run onboarding. Private to the owner. */
  onboarded_at?: string | null;
  created_at: string;
}

export interface Receipt {
  id: string;
  user_id: string;
  restaurant_name: string;
  location_city?: string;
  /** ISO 3166-1 alpha-2 copied at save time from the receipt or the diner. */
  country?: string | null;
  location_lat?: number;
  location_lng?: number;
  subtotal: number;
  tax: number;
  total: number;
  total_calories: number;
  calories_per_dollar: number;
  value_score: number;
  image_url?: string;
  /** MD5 on native, SHA-256 on web. Null on receipts saved before hashing. */
  image_hash?: string | null;
  raw_ocr_text?: string;
  /** Diner-reviewed calendar day. Null when they left the date blank. */
  receipt_date?: string | null;
  /** Set only by scan-receipt after a successful read. Clients cannot write it. */
  score_backed?: boolean;
  /** Client-generated idempotency key for an offline or retried save. */
  client_request_id?: string | null;
  /** Local-only flag for a receipt waiting in the offline scan queue. */
  pending_sync?: boolean;
  created_at: string;
  line_items?: LineItem[];
}

export type DuplicateMatchRule = 'details' | 'photo' | 'both';

export interface PossibleDuplicateReceipt {
  id: string;
  created_at: string;
  total: number;
  restaurant_name: string;
  matched_rule: DuplicateMatchRule;
}

export interface DuplicateReceiptQuery {
  restaurantName: string;
  city?: string | null;
  total: number;
  createdAt: string;
  /** Reviewed receipt day. When set, the duplicate check uses this instead of createdAt. */
  receiptDate?: string | null;
  imageHash?: string | null;
  excludeReceiptId?: string | null;
}

export interface LineItem {
  id: string;
  receipt_id: string;
  item_name: string;
  price: number;
  quantity: number;
  calories?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  nutrition_api_id?: string;
  matched_confidence?: number;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  icon_url?: string;
  category: string;
  earned?: boolean;
  earned_at?: string;
}

export interface Post {
  id: string;
  user_id: string;
  receipt_id?: string;
  caption?: string;
  image_url?: string;
  /** Snapshot of the shared receipt score. Receipts stay private. */
  calories_per_dollar?: number | string | null;
  likes_count: number;
  comments_count: number;
  created_at: string;
  hidden_at?: string | null;
  /** Name shown on the feed. Receipts stay private. */
  author_name?: string | null;
  user?: User;
  /** Go or Avoid when this post is a restaurant verdict. */
  verdict?: 'go' | 'avoid' | null;
  restaurant_key?: string | null;
  city_key?: string | null;
  restaurant_name?: string | null;
  city?: string | null;
  updated_at?: string | null;
}

/** Public diner card. Diet, bio, and premium stay off this type. */
export interface DinerProfile {
  id: string;
  display_name: string;
  city: string | null;
  best_value_score: number;
  total_scans: number;
  hidden_at?: string | null;
}

export interface FollowCounts {
  followers: number;
  following: number;
}

export type NotificationKind =
  | 'like'
  | 'comment'
  | 'follow'
  | 'go_verdict'
  | 'content_hidden'
  | 'content_unhidden'
  | 'appeal_upheld'
  | 'appeal_restored'
  | 'bitter_trend'
  | 'dish_trend'
  | 'saved_price_change'
  | 'budget_reminder'
  | 'moderation'
  | 'account_security';

export interface AppNotification {
  id: string;
  user_id: string;
  actor_id: string | null;
  kind: NotificationKind;
  post_id: string | null;
  created_at: string;
  read_at: string | null;
  actor_name: string;
  restaurant_name?: string | null;
  body?: string | null;
  target_type?: 'post' | 'comment' | 'review' | 'user' | null;
  target_id?: string | null;
  reason?: 'spam' | 'harassment' | 'inappropriate' | 'false_info' | 'other' | null;
  city?: string | null;
  item_name?: string | null;
  receipt_id?: string | null;
  post_hidden?: boolean;
  post_missing?: boolean;
}

export interface NotificationPreferences {
  user_id: string;
  likes: boolean;
  comments: boolean;
  follows: boolean;
  go_verdicts: boolean;
  bitter_trends: boolean;
  budget_reminders: boolean;
  saved_changes: boolean;
  push_likes: boolean;
  push_comments: boolean;
  push_follows: boolean;
  push_go_verdicts: boolean;
  push_bitter_trends: boolean;
  push_budget_reminders: boolean;
  push_saved_changes: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  updated_at: string;
}

export interface PushTokenExport {
  id: string;
  token: string;
  platform: 'ios' | 'android';
  last_seen: string;
  enabled: boolean;
  created_at: string;
}

export interface UserFollow {
  following_id: string;
  created_at: string;
  /** Public display name of the followed diner. Null when that profile is hidden. */
  following_display_name?: string | null;
}

/** Public id and display name for another diner in a personal data export. */
export interface ExportPublicDiner {
  id: string;
  display_name: string | null;
}

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  body: string;
  display_name: string;
  created_at: string;
  hidden_at?: string | null;
}

/** Fields the leaderboard is allowed to show. Profile fields stay off this type. */
export interface LeaderboardEntry {
  rank: number;
  user: LeaderboardUser;
  best_score: number;
  total_scans: number;
}

export interface LeaderboardUser {
  id: string;
  display_name: string;
  city?: string;
  country?: string;
}

export interface ScopedDinerLeaderboard {
  entries: LeaderboardEntry[];
  viewerRank: number | null;
}

export interface RestaurantLeaderboardEntry {
  rank: number;
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  country: string | null;
  score: number;
  band: string;
  confidence: string;
  sampleCount: number;
}

export interface RestaurantReview {
  id: string;
  user_id: string;
  restaurant_name: string;
  restaurant_key: string;
  city: string;
  rating: number;
  body: string;
  display_name: string;
  receipt_id: string | null;
  created_at: string;
  updated_at: string;
  hidden_at?: string | null;
}

export interface ItemTag {
  id: string;
  line_item_id: string;
  tag: string;
  up_votes: number;
  down_votes: number;
  created_at: string;
}

export interface ItemTagVote {
  id: string;
  user_id: string;
  item_name: string;
  restaurant_name: string;
  tag: string;
  vote: number;
}

export interface ItemTagTally {
  id: string;
  item_name: string;
  restaurant_name: string;
  tag: string;
  up_votes: number;
  down_votes: number;
}

export interface ItemMedian {
  id: string;
  item_name: string;
  restaurant_name: string | null;
  city: string | null;
  median_price: number | null;
  average_price: number | null;
  median_calories: number | null;
  sample_count: number;
}

export interface ItemPriceHistory {
  id: string;
  item_name: string;
  restaurant_name: string;
  city: string;
  week_start: string;
  average_price: number;
  sample_count: number;
  updated_at: string;
}

export interface EarnedBadgeExport {
  badge_id: string;
  earned_at: string;
}

export interface RestaurantFavorite {
  restaurant_key: string;
  restaurant_name: string;
  created_at: string;
}

export interface DishFavorite {
  city_key: string;
  restaurant_key: string;
  item_key: string;
  item_name: string;
  restaurant_name: string;
  city: string;
  created_at: string;
}

export interface SavedItemWatchExport {
  item_kind: 'restaurant' | 'dish';
  restaurant_key: string;
  city_key: string;
  item_key: string;
  last_band: string | null;
  last_price: number | null;
  last_alert_at: string | null;
  updated_at: string;
}

export interface UserDataExport {
  exported_at: string;
  user: User;
  receipts: Receipt[];
  line_items: LineItem[];
  earned_badges: EarnedBadgeExport[];
  posts: Post[];
  post_likes: Array<{ post_id: string }>;
  post_comments: PostComment[];
  user_follows: UserFollow[];
  notifications: AppNotification[];
  notification_preferences: NotificationPreferences;
  push_tokens: PushTokenExport[];
  restaurant_favorites: RestaurantFavorite[];
  dish_favorites: DishFavorite[];
  saved_item_watch: SavedItemWatchExport[];
  content_reports: ContentReport[];
  user_blocks: Array<{
    blocked_id: string;
    created_at: string;
    blocked_display_name?: string | null;
  }>;
  meal_ratings: Array<{
    id: string;
    receipt_id: string;
    line_item_id: string | null;
    taste: number | null;
    quality: number | null;
    portion: number | null;
    would_order_again: boolean | null;
    note: string | null;
    score_excluded?: boolean;
    created_at: string;
    updated_at: string;
  }>;
  monthly_budget: number | null;
  reviews: RestaurantReview[];
  tag_votes: ItemTagVote[];
  content_appeals: ContentAppeal[];
  moderation_notices: Array<{
    id: string;
    kind: string;
    body: string | null;
    target_type: string | null;
    target_id: string | null;
    reason: string | null;
    created_at: string;
    read_at: string | null;
  }>;
}

export const CONTENT_REPORT_REASONS = [
  'spam',
  'harassment',
  'inappropriate',
  'false_info',
  'other',
] as const;
export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

export const CONTENT_REPORT_TARGETS = ['post', 'comment', 'review', 'user'] as const;
export type ContentReportTarget = (typeof CONTENT_REPORT_TARGETS)[number];

export type ContentReportStatus = 'open' | 'actioned' | 'dismissed';

export interface ContentReport {
  id: string;
  reporter_id: string;
  target_type: ContentReportTarget;
  target_id: string;
  reason: ContentReportReason;
  note: string | null;
  status: ContentReportStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface OpenReportGroup {
  target_type: ContentReportTarget;
  target_id: string;
  report_count: number;
  reasons: ContentReportReason[];
  latest_at: string;
  hidden: boolean;
  preview: string | null;
  author_id: string | null;
}

export const APPEAL_TARGETS = ['post', 'comment', 'review'] as const;
export type AppealTarget = (typeof APPEAL_TARGETS)[number];

export type ContentAppealStatus = 'open' | 'upheld' | 'restored';

export interface ContentAppeal {
  id: string;
  author_id: string;
  target_type: AppealTarget;
  target_id: string;
  reason: string;
  status: ContentAppealStatus;
  decision_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface AppealReportHistory {
  reason: ContentReportReason;
  note: string | null;
  status: ContentReportStatus;
  created_at: string;
}

export interface OpenAppealGroup {
  id: string;
  author_id: string;
  target_type: AppealTarget;
  target_id: string;
  reason: string;
  created_at: string;
  preview: string | null;
  report_count: number;
  reports: AppealReportHistory[];
  hidden: boolean;
}

export const MODERATION_ACTIONS = [
  'hide',
  'unhide',
  'role_grant',
  'role_revoke',
  'appeal_uphold',
  'appeal_restore',
  'score_flag',
  'score_clear',
  'score_confirm',
] as const;
export type ModerationActionKind = (typeof MODERATION_ACTIONS)[number];

export const MODERATION_ACTION_TARGETS = [
  'post',
  'comment',
  'review',
  'user',
  'appeal',
  'score_flag',
] as const;
export type ModerationActionTarget = (typeof MODERATION_ACTION_TARGETS)[number];

export interface ModerationAction {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: ModerationActionKind;
  target_type: ModerationActionTarget;
  target_id: string;
  target_preview: string | null;
  target_author_id: string | null;
  restaurant_name: string | null;
  restaurant_city: string | null;
  target_available: boolean;
  reason: string | null;
  created_at: string;
  automatic: boolean;
  actor_deleted: boolean;
}

export interface OpenScoreFlag {
  id: string;
  restaurant_key: string;
  city_key: string;
  restaurant_name: string;
  city: string;
  rating_count: number;
  window_started_at: string;
  created_at: string;
}

export type OpsHealthPeriod = 1 | 7 | 30;

export interface OpsHealthDayCount {
  day: string;
  count: number;
}

export interface OpsHealthErrorFingerprint {
  fingerprint: string;
  message: string;
  count: number;
}

export interface OpsHealthScanDay {
  day: string;
  fresh_scans: number;
  cached_scans: number;
  refunded_scans: number;
  users_at_limit: number;
}

export interface OpsHealth {
  days: OpsHealthPeriod;
  errors_by_day: OpsHealthDayCount[];
  top_errors: OpsHealthErrorFingerprint[];
  scans_by_day: OpsHealthScanDay[];
  global_scans_today: number;
  global_scan_cap: number;
  open_reports: number;
  pending_appeals: number;
  pending_score_flags: number;
  auto_hidden_items: number;
  exports_by_day: OpsHealthDayCount[];
  last_cleanup_app_errors: string | null;
  last_cleanup_read_notifications: string | null;
  scan_prompt_tokens: number;
  scan_completion_tokens: number;
  scan_total_tokens: number;
  estimated_scan_cost_usd: number;
  precheck_passed: number;
  precheck_warned: number;
  precheck_overridden: number;
  precheck_retaken: number;
}
