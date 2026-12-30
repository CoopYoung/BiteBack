export {
  fetchRecentReceipts,
  fetchScannedRestaurantNames,
  fetchReceiptHistory,
  historyCursorFrom,
  fetchScanStreak,
  fetchWeekInReview,
  fetchBestMeals,
  saveReceipt,
  updateDraftReceipt,
  parseReceiptImage,
  findPossibleDuplicateReceipts,
  hashReceiptImage,
  createDraftReceipt,
  addLineItems,
  deleteReceipt,
  getReceiptWithItems,
  getUserReceipts,
  storeReceiptPhoto,
  deleteOwnReceipt,
  replaceReceiptLineItems,
  retryReceiptPhoto,
  resolveReceiptImageUrl,
  fetchReceipt,
  fetchLineItems,
  fetchItemMedian,
} from '@/lib/api/receipts';
export {
  deleteQueuedScan,
  dismissQueuedDuplicate,
  fetchPendingHistoryReceipts,
  fetchQueuedScanCount,
  fetchQueuedScans,
  isQueueableReceiptSaveFailure,
  queueReceiptSave,
  retryQueuedScan,
  setActiveScanQueueUser,
  subscribeScanQueue,
  syncQueuedScans,
} from '@/lib/api/scanQueue';
export type { QueuedScanLineItem, QueuedScanSave, QueueReceiptSaveInput } from '@/lib/api/scanQueue';
export { createClientRequestId } from '@/lib/uuid';
export {
  SCAN_QUEUE_BACKOFF_BASE_MS,
  SCAN_QUEUE_STORAGE_UNAVAILABLE,
} from '@/lib/scanQueue';
export type { ReceiptLineItemInput } from '@/lib/api/receipts';
export type { ParsedReceipt, ReceiptParser } from '@/lib/receiptParser';
export type { DuplicateReceiptQuery, PossibleDuplicateReceipt } from '@/types';
export type { HistoryCursor, TimeIdCursor } from '@/lib/paging';
export { timeIdCursorFrom } from '@/lib/paging';
export type { WeekInReview } from '@/lib/week';
export { fetchMyMonthlyInsights, setMyMonthlyBudget } from '@/lib/api/insights';
export type { MonthlyInsights, MonthlyInsightsMeal } from '@/lib/insights';

export { fetchRestaurantSpots } from '@/lib/api/restaurants';
export {
  fetchDishFavorites,
  fetchRestaurantFavorites,
  setDishFavorite,
  setRestaurantFavorite,
} from '@/lib/api/favorites';
export type { DishFavorite, RestaurantFavorite } from '@/lib/api/favorites';
export {
  fetchLeaderboard,
  fetchScopedDinerLeaderboard,
  fetchScopedRestaurantLeaderboard,
} from '@/lib/api/leaderboard';
export { fetchUserBadges } from '@/lib/api/badges';

export {
  fetchRestaurantReviews,
  saveRestaurantReview,
  deleteRestaurantReview,
} from '@/lib/api/reviews';
export type { RestaurantReviewBundle } from '@/lib/api/reviews';

export { fetchItemTagContext, createItemTag, setItemTagVote } from '@/lib/api/tags';
export type { ItemTagContext } from '@/lib/api/tags';

export {
  fetchReceiptRatings,
  saveMealRating,
  fetchRestaurantRatingSummary,
  fetchItemRatingSummaries,
} from '@/lib/api/ratings';
export type { ItemRatingSummary, MealRating, RatingSummary } from '@/lib/api/ratings';

export {
  fetchRestaurantBitterScore,
  fetchItemBitterScores,
  fetchCityBitterScores,
} from '@/lib/api/bitter';
export type { BitterScore } from '@/lib/api/bitter';

export {
  fetchDiscoverCities,
  fetchDiscoverList,
  fetchDiscoverLists,
  fetchRestaurantBitterWeeks,
  fetchRestaurantSparkline,
  searchCityDishes,
  searchCityRestaurants,
} from '@/lib/api/discover';
export {
  fetchFriendsGoPicks,
  fetchOwnRestaurantVerdict,
  fetchRestaurantVerdictTally,
  saveRestaurantVerdict,
} from '@/lib/api/verdicts';
export type {
  FriendsGoPick,
  RestaurantVerdict,
  VerdictKind,
  VerdictTally,
} from '@/lib/api/verdicts';
export type {
  BitterWeekSnapshot,
  DiscoverCity,
  DiscoverListKind,
  DiscoverRestaurant,
} from '@/lib/api/discover';
export type { DishSearchCursor, DishSearchFilters, DishSearchHit, DishSearchSort } from '@/lib/api/discover';
export { fetchDishDetail } from '@/lib/api/dish';
export type { DishDetail } from '@/lib/api/dish';
export { fetchRestaurantCompare } from '@/lib/api/compare';
export type { CompareRestaurantRef, RestaurantCompareResult } from '@/lib/api/compare';

export { fetchPriceOutlookData } from '@/lib/api/prices';
export type { PriceOutlookData } from '@/lib/api/prices';

export {
  createPost,
  createPostComment,
  deleteOwnPost,
  deleteOwnPostComment,
  fetchDinerPosts,
  fetchDinerProfile,
  fetchFollowCounts,
  fetchFollowing,
  fetchMyPostLikes,
  fetchNotificationPreferences,
  fetchNotifications,
  fetchPostComments,
  fetchRecentPosts,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationsRead,
  setNotificationPreferences,
  setFollow,
  setPostLike,
} from '@/lib/api/social';
export { fetchOwnProfile, syncOwnTimeZone, updateUserProfile, markOnboarded, exportUserData, deleteOwnAccount } from '@/lib/api/account';
export {
  fetchMySubscription,
  syncPremium,
  demoPurchasePremium,
  demoRestorePremium,
  clientHasPremiumEntitlement,
  configurePurchases,
  fetchPaywallPackages,
  logOutPurchases,
  openManageSubscriptions,
  purchasePaywallPackage,
  purchasesAvailability,
  restorePaywallPurchases,
  subscriptionManagementUrl,
} from '@/lib/api/premium';
export type { PaywallPackage, PurchaseOutcome, SubscriptionRecord } from '@/lib/api/premium';
export {
  deliverUserDataExport,
  receiptsToCsv,
  EXPORT_JSON_FILENAME,
  EXPORT_CSV_FILENAME,
  EXPORT_RATE_LIMIT_MESSAGE,
  isExportRateLimitError,
} from '@/lib/exportFiles';
export { getNutritionData, batchGetNutrition, estimateCalories } from '@/lib/api/nutrition';
export { fetchScanQuota, scanReceiptPhoto } from '@/lib/api/scan';
export type { ScanQuota } from '@/lib/api/scan';
export { isDemoMode } from '@/lib/demo';

export {
  actionContentReports,
  decideContentAppeal,
  dismissContentReports,
  fetchIsModerator,
  fetchModerationActions,
  fetchMyBlocks,
  fetchOpenAppealQueue,
  fetchOpenReportQueue,
  fetchOpenScoreFlags,
  fetchOwnAppeals,
  hideContentTarget,
  reviewScoreFlag,
  setUserBlock,
  submitContentAppeal,
  submitContentReport,
  unhideContentTarget,
} from '@/lib/api/moderation';
export { fetchOpsHealth } from '@/lib/api/opsHealth';
export {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchCityProgress,
  saveCityEditorPick,
} from '@/lib/api/coldStart';
export type { CityProgress, EditorPick, FallbackCity } from '@/lib/coldStart';
export { recordScanPrecheck } from '@/lib/api/scanPrecheck';
export type { ScanPrecheckOutcome } from '@/lib/api/scanPrecheck';

export { logAppError, reportAppError, installUnhandledRejectionHandler } from '@/lib/api/errors';
export type { AppErrorReport } from '@/lib/api/errors';
export { toUserMessage } from '@/lib/errorMessages';

export {
  subscribeToUserTable,
  subscribeToLeaderboard,
  subscribeToBadges,
  subscribeToUserReceipts,
  subscribeToPosts,
  subscribeToOwnProfile,
  subscribeToReceiptDetail,
} from '@/lib/services/realtime';
