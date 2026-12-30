import { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  TextInput,
  Share,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { saveReceipt, updateDraftReceipt, parseReceiptImage, fetchReceipt, fetchLineItems, fetchItemMedian, getNutritionData, createPost, fetchRestaurantReviews, saveRestaurantReview, deleteRestaurantReview, fetchItemTagContext, createItemTag, setItemTagVote, fetchPriceOutlookData, retryReceiptPhoto, deleteOwnReceipt, replaceReceiptLineItems, subscribeToReceiptDetail, findPossibleDuplicateReceipts, hashReceiptImage, fetchReceiptRatings, saveMealRating, fetchRestaurantBitterScore, fetchReceiptHistory, isQueueableReceiptSaveFailure, queueReceiptSave, SCAN_QUEUE_STORAGE_UNAVAILABLE, createClientRequestId, isDemoMode, submitContentReport, type TimeIdCursor, type RestaurantReviewBundle, type PossibleDuplicateReceipt, type MealRating, type BitterScore } from '@/lib/api';
import { isFirstScanInCity } from '@/lib/coldStart';
import type { ContentReportReason, RestaurantReview } from '@/types';
import { calorieSourceFromLookup, calorieSourceLabel, type CalorieSource } from '@/lib/calorieSource';
import { isOnline, subscribeConnectivity } from '@/lib/connectivity';
import { showAlert } from '@/lib/alert';
import { isRateLimitError, writeFailureMessage } from '@/lib/writeErrors';
import { draftAmountInput, draftRestaurantInput, isUnfinishedDraft } from '@/lib/drafts';
import {
  computedReceiptTotal,
  impliedTip,
  receiptDateInput,
  receiptDateWarning,
  receiptDisplayDate,
  resolveReviewValues,
  totalsMismatch,
  validateReceiptDate,
  validateReceiptReview,
} from '@/lib/receiptReview';
import { storagePathFromReference } from '@/lib/receiptImage';
import { coalesceAsync } from '@/lib/coalesce';
import { calculateValueScore, formatCurrency, formatDate, hasUnknownCalories, sumKnownCalories, asNumber } from '@/lib/utils';
import { ReceiptPhoto } from '@/components/ReceiptPhoto';
import { RestaurantReviews } from '@/components/RestaurantReviews';
import { ReportSheet } from '@/components/ReportSheet';
import { CalorieEstimateNotice } from '@/components/CalorieEstimateNotice';
import { ItemTags, type ItemTagGroup } from '@/components/ItemTags';
import { SUGGESTED_ITEM_TAGS } from '@/constants/itemTags';
import { isValidTag, mergeItemTags, normalizeTag, type TagChip } from '@/lib/tags';
import { buildItemTrends, buildRestaurantTrend, type PriceTrend } from '@/lib/prices';
import { PriceOutlook } from '@/components/PriceOutlook';
import { MealRatingCard } from '@/components/MealRatingCard';
import { VerdictCard } from '@/components/VerdictCard';
import { BitterScaleBadge } from '@/components/BitterScaleBadge';
import type { MealRatingInput } from '@/lib/ratings';
import { LineItem, Receipt } from '@/types';
import { COLORS, THEME } from '@/constants/colors';
import { Icon } from '@/components/Icon';
import { SuccessMark } from '@/components/SuccessMark';
import { FirstCityScanNote } from '@/components/FirstCityScanNote';
import { PressableScale } from '@/components/PressableScale';
import { ErrorShake } from '@/components/ErrorShake';

interface DraftLineItem {
  key: string;
  id?: string;
  item_name: string;
  price: number;
  quantity: number;
  calories: number | null;
  calorieSource?: CalorieSource | null;
  matchedFood?: string | null;
  nutritionConfidence?: string | null;
  pendingCalories?: number | null;
}

export default function ResultsScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const { receiptId, imageUri, imagePath, manual, firstCityScan: firstCityScanParam } = useLocalSearchParams();
  const firstCityScan = Array.isArray(firstCityScanParam) ? firstCityScanParam[0] : firstCityScanParam;
  const [storedPath, setStoredPath] = useState(typeof imagePath === 'string' ? imagePath : '');
  const [editingDraft, setEditingDraft] = useState(false);
  const [editingSaved, setEditingSaved] = useState(false);
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const editingDraftRef = useRef(false);

  // History opens with a receipt id and no local photo. A saved receipt stays
  // read-only until the owner chooses Edit. An unfinished draft (total not
  // greater than 0) switches to the edit form so it can be finished or discarded.
  const [completedManualReceipt, setCompletedManualReceipt] = useState<string | null>(null);
  const isManualEntry =
    typeof receiptId === 'string' && manual === receiptId && completedManualReceipt !== receiptId;
  const openedFromHistory = !!receiptId && !imageUri && !isManualEntry;
  const isViewMode = openedFromHistory && !editingDraft && !editingSaved;

  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [isLoadingReceipt, setIsLoadingReceipt] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState(user?.city ?? '');
  const [receiptDate, setReceiptDate] = useState('');
  const [subtotal, setSubtotal] = useState('');
  const [tax, setTax] = useState('');
  const [tip, setTip] = useState('');
  const [total, setTotal] = useState('');
  const [calories, setCalories] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showSaveSuccess, setShowSaveSuccess] = useState(false);
  const [saveShake, setSaveShake] = useState(0);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<PossibleDuplicateReceipt[]>([]);
  const [pendingImageHash, setPendingImageHash] = useState<string | null>(null);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [savedItems, setSavedItems] = useState<LineItem[]>([]);
  const [lineItemError, setLineItemError] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemQuantity, setItemQuantity] = useState('1');
  const [itemCalories, setItemCalories] = useState('');
  const [itemHint, setItemHint] = useState<string | null>(null);
  const [caloriesEdited, setCaloriesEdited] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [scanNeedsPremium, setScanNeedsPremium] = useState(false);
  const [mismatchConfirmed, setMismatchConfirmed] = useState(false);
  const [scanConsistency, setScanConsistency] = useState<string | null>(null);
  const [scanDiscount, setScanDiscount] = useState(0);
  const [extractionWarning, setExtractionWarning] = useState<string | null>(null);
  const [retakeRecommended, setRetakeRecommended] = useState(false);
  const [dateNeedsConfirm, setDateNeedsConfirm] = useState(false);
  const [dateConfirmed, setDateConfirmed] = useState(false);
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [scanAttempt, setScanAttempt] = useState(0);
  const scanAppliedRef = useRef(false);
  const [reviewBundle, setReviewBundle] = useState<RestaurantReviewBundle | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [isLoadingMoreReviews, setIsLoadingMoreReviews] = useState(false);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const reviewCursor = useRef<TimeIdCursor | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const [reportReview, setReportReview] = useState<RestaurantReview | null>(null);
  const [tagGroups, setTagGroups] = useState<ItemTagGroup[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const [isLoadingTags, setIsLoadingTags] = useState(false);
  const [tagAttempt, setTagAttempt] = useState(0);
  const [restaurantTrend, setRestaurantTrend] = useState<PriceTrend | null>(null);
  const [itemTrends, setItemTrends] = useState<PriceTrend[]>([]);
  const [outlookError, setOutlookError] = useState<string | null>(null);
  const [isLoadingOutlook, setIsLoadingOutlook] = useState(false);
  const [outlookAttempt, setOutlookAttempt] = useState(0);
  const [bitterScore, setBitterScore] = useState<BitterScore | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [mealRatings, setMealRatings] = useState<MealRating[]>([]);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [isLoadingRatings, setIsLoadingRatings] = useState(false);
  const [isSavingRating, setIsSavingRating] = useState(false);
  const [ratingAttempt, setRatingAttempt] = useState(0);
  const itemKey = useRef(0);
  const loadGeneration = useRef(0);
  const clientRequestIdRef = useRef(createClientRequestId());
  const clientRequestReceiptRef = useRef<string | null>(null);
  if (typeof receiptId === 'string' && clientRequestReceiptRef.current !== receiptId) {
    clientRequestReceiptRef.current = receiptId;
    clientRequestIdRef.current = createClientRequestId();
  }

  const userCity = user?.city ?? '';
  useEffect(() => {
    if (typeof receiptId !== 'string' || manual !== receiptId) return;
    setCompletedManualReceipt(null);
    setReceipt(null);
    setStoredPath('');
    setEditingDraft(false);
    editingDraftRef.current = false;
    setEditingSaved(false);
    setEditingItemKey(null);
    setRestaurantName('');
    setCity(userCity);
    setReceiptDate('');
    setSubtotal('');
    setTax('');
    setTip('');
    setTotal('');
    setCalories('');
    setDuplicateMatches([]);
    setPendingImageHash(null);
    setDraftItems([]);
    setSavedItems([]);
    setItemName('');
    setItemPrice('');
    setItemQuantity('1');
    setItemCalories('');
    setItemHint(null);
    setCaloriesEdited(false);
    setScanMessage(null);
    setScanNeedsPremium(false);
    setScanDiscount(0);
    setExtractionWarning(null);
    setRetakeRecommended(false);
    setIsScanningReceipt(false);
    scanAppliedRef.current = false;
    // Reset only when a new manual receipt is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptId, manual]);

  useEffect(() => {
    if (isViewMode && receiptId) {
      loadReceipt(receiptId as string);
    }
  }, [isViewMode, receiptId]);

  useEffect(() => {
    if (isViewMode || typeof receiptId !== 'string' || !imageUri) return;
    let cancelled = false;
    setIsScanningReceipt(true);
    void (async () => {
      try {
        const data = await fetchReceipt(receiptId);
        if (cancelled || !data) return;
        setCity((current) => current || data.location_city?.trim() || user?.city || '');
        setReceiptDate((current) => current || receiptDateInput(data.receipt_date));
        if (data.image_hash) setPendingImageHash(data.image_hash);
      } catch {
        if (!cancelled) {
          setCity((current) => current || user?.city || '');
          setReceiptDate((current) => current);
        }
      }
      try {
        if (typeof parseReceiptImage !== 'function') return;
        const imageHash = await hashReceiptImage(imageUri as string);
        const parsed = await parseReceiptImage(imageUri as string, {
          imagePath: typeof imagePath === 'string' ? imagePath : storedPath,
          imageHash,
          receiptId: typeof receiptId === 'string' ? receiptId : null,
        });
        if (cancelled || !parsed) return;
        if (parsed.scanMessage) {
          setScanMessage(parsed.scanMessage);
          setScanNeedsPremium(parsed.scanError === 'limit' && parsed.scanTier !== 'premium');
        } else {
          setScanMessage(null);
          setScanNeedsPremium(false);
        }
        if (parsed.restaurantName.trim()) {
          setRestaurantName((current) => current || parsed.restaurantName.trim());
        }
        if (parsed.city.trim()) setCity((current) => current || parsed.city.trim());
        if (parsed.date) setReceiptDate((current) => current || parsed.date || '');
        if (parsed.subtotal != null) setSubtotal((current) => current || String(parsed.subtotal));
        if (parsed.tax != null) setTax((current) => current || String(parsed.tax));
        if (parsed.tip != null) setTip((current) => current || String(parsed.tip));
        if (parsed.total != null) setTotal((current) => current || String(parsed.total));
        if (parsed.consistency) setScanConsistency(parsed.consistency);
        if (parsed.discount != null && parsed.discount > 0) setScanDiscount(parsed.discount);
        if (parsed.extractionWarning) setExtractionWarning(parsed.extractionWarning);
        setRetakeRecommended(parsed.retakeRecommended === true);
        setDateNeedsConfirm(parsed.dateNeedsConfirm === true);
        setDateConfirmed(false);
        if (parsed.items.length > 0) {
          scanAppliedRef.current = true;
          setDraftItems((current) =>
            current.length > 0
              ? current
              : parsed.items.map((item, index) => ({
                  key: `parsed-${index}`,
                  item_name: item.name,
                  price: item.price,
                  quantity: item.quantity,
                  calories: item.calories,
                })),
          );
          const filled: Array<{
            name: string;
            price: number;
            quantity: number;
            calories: number | null;
            calorieSource: CalorieSource | null;
            matchedFood?: string | null;
            nutritionConfidence?: string | null;
            pendingCalories?: number | null;
          }> = await Promise.all(
            parsed.items.map(async (item) => {
              try {
                const nutrition = await getNutritionData(item.name);
                const calorieSource =
                  calorieSourceFromLookup(nutrition, false) ?? (item.calories != null ? 'manual' : null);
                const lowConfidence = nutrition?.confidence === 'low';
                return {
                  name: item.name,
                  price: item.price,
                  quantity: item.quantity,
                  calories:
                    item.calories ??
                    (nutrition && !lowConfidence ? nutrition.calories * item.quantity : null),
                  calorieSource: lowConfidence ? null : calorieSource,
                  matchedFood: nutrition?.description ?? null,
                  nutritionConfidence: nutrition?.confidence ?? null,
                  pendingCalories: lowConfidence && nutrition ? nutrition.calories * item.quantity : null,
                };
              } catch {
                return {
                  name: item.name,
                  price: item.price,
                  quantity: item.quantity,
                  calories: item.calories,
                  calorieSource: item.calories != null ? ('manual' as const) : null,
                };
              }
            }),
          );
          if (!cancelled) {
            setDraftItems((current) =>
              current.length === filled.length
                ? current.map((row, index) => ({
                    ...row,
                    calories: row.calories ?? filled[index]?.calories ?? null,
                    calorieSource: filled[index]?.calorieSource ?? row.calorieSource ?? null,
                    matchedFood: filled[index]?.matchedFood ?? row.matchedFood ?? null,
                    nutritionConfidence: filled[index]?.nutritionConfidence ?? row.nutritionConfidence ?? null,
                    pendingCalories: filled[index]?.pendingCalories ?? row.pendingCalories ?? null,
                  }))
                : current,
            );
          }
        }
        if (user?.id && parsed.rawText) {
          void updateDraftReceipt(receiptId, user.id, { rawOcrText: parsed.rawText }).catch(() => undefined);
        }
      } catch {
        if (!cancelled) {
          setScanMessage('This receipt could not be read. Enter the details below.');
        }
      } finally {
        if (!cancelled) setIsScanningReceipt(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isViewMode, receiptId, imageUri, imagePath, storedPath, user?.city, user?.id, scanAttempt]);

  useEffect(() => {
    if (isViewMode || typeof imageUri !== 'string' || !imageUri) return;
    return subscribeConnectivity((online) => {
      if (!online || scanAppliedRef.current) return;
      if (restaurantName.trim() || draftItems.length > 0) return;
      void (async () => {
        try {
          const imageHash = await hashReceiptImage(imageUri);
          const parsed = await parseReceiptImage(imageUri, {
            imagePath: typeof imagePath === 'string' ? imagePath : storedPath,
            imageHash,
            receiptId: typeof receiptId === 'string' ? receiptId : null,
          });
          if (!parsed.restaurantName.trim() && parsed.items.length === 0) {
            if (parsed.scanMessage) {
              setScanMessage(parsed.scanMessage);
              setScanNeedsPremium(parsed.scanError === 'limit' && parsed.scanTier !== 'premium');
            }
            return;
          }
          scanAppliedRef.current = true;
          setScanMessage(null);
          setScanNeedsPremium(false);
          if (parsed.restaurantName.trim()) setRestaurantName((current) => current || parsed.restaurantName.trim());
          if (parsed.city.trim()) setCity((current) => current || parsed.city.trim());
          if (parsed.date) setReceiptDate((current) => current || parsed.date || '');
          if (parsed.subtotal != null) setSubtotal((current) => current || String(parsed.subtotal));
          if (parsed.tax != null) setTax((current) => current || String(parsed.tax));
          if (parsed.tip != null) setTip((current) => current || String(parsed.tip));
          if (parsed.total != null) setTotal((current) => current || String(parsed.total));
          setDateNeedsConfirm(parsed.dateNeedsConfirm === true);
          setDateConfirmed(false);
          if (parsed.items.length > 0) {
            setDraftItems((current) =>
              current.length > 0
                ? current
                : parsed.items.map((item, index) => ({
                    key: `parsed-${index}`,
                    item_name: item.name,
                    price: item.price,
                    quantity: item.quantity,
                    calories: item.calories,
                  })),
            );
          }
        } catch {
          // Manual entry stays available if the retry fails.
        }
      })();
    });
  }, [isViewMode, imageUri, imagePath, storedPath, restaurantName, draftItems.length]);

  useEffect(() => {
    if (!isViewMode || typeof receiptId !== 'string') return;
    let active = true;
    const reload = coalesceAsync(() => {
      if (!active) return Promise.resolve();
      return loadReceipt(receiptId, { silent: true });
    });
    const unsubscribe = subscribeToReceiptDetail(receiptId, () => {
      reload();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [isViewMode, receiptId]);

  useEffect(() => {
    if (isViewMode || caloriesEdited) return;
    const summed = sumKnownCalories(draftItems);
    if (summed > 0) setCalories(String(summed));
  }, [draftItems, caloriesEdited, isViewMode]);

  const unknownCalories = !isViewMode && hasUnknownCalories(draftItems);

  const reviewRestaurant = (isViewMode ? receipt?.restaurant_name : restaurantName)?.trim() ?? '';

  useEffect(() => {
    const restaurant = (isViewMode ? receipt?.restaurant_name : restaurantName)?.trim() ?? '';
    const cityName = isViewMode ? receipt?.location_city : city;
    if (restaurant.length < 2) {
      setBitterScore(null);
      return;
    }
    let cancelled = false;
    fetchRestaurantBitterScore(restaurant, cityName)
      .then((row) => {
        if (!cancelled) setBitterScore(row);
      })
      .catch(() => {
        if (!cancelled) setBitterScore(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isViewMode, receipt?.restaurant_name, receipt?.location_city, restaurantName, city]);

  useEffect(() => {
    if (!isViewMode || typeof receiptId !== 'string' || !user?.id) {
      setMealRatings([]);
      setRatingError(null);
      setIsLoadingRatings(false);
      return;
    }
    let cancelled = false;
    setIsLoadingRatings(true);
    setRatingError(null);
    fetchReceiptRatings(receiptId, user.id)
      .then((rows) => {
        if (!cancelled) setMealRatings(rows);
      })
      .catch(() => {
        if (!cancelled) setRatingError('Could not load your rating');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRatings(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isViewMode, receiptId, user?.id, ratingAttempt]);

  useEffect(() => {
    if (!isViewMode || reviewRestaurant.length < 2) {
      setReviewBundle(null);
      setReviewError(null);
      setIsLoadingReviews(false);
      return;
    }

    let cancelled = false;
    setIsLoadingReviews(true);
    setReviewError(null);
    fetchRestaurantReviews(reviewRestaurant, user?.id)
      .then((bundle) => {
        if (!cancelled) {
          setReviewBundle(bundle);
          setReviewsHasMore(bundle.reviews.length === 20);
          const last = bundle.reviews[bundle.reviews.length - 1];
          reviewCursor.current = last ? { id: last.id, createdAt: last.created_at } : null;
        }
      })
      .catch(() => {
        if (!cancelled) setReviewError('Could not load reviews');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingReviews(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isViewMode, reviewRestaurant, user?.id, reviewAttempt]);

  const loadMoreReviews = () => {
    if (!reviewsHasMore || isLoadingReviews || isLoadingMoreReviews || reviewRestaurant.length < 2) return;
    setIsLoadingMoreReviews(true);
    void fetchRestaurantReviews(reviewRestaurant, user?.id, { cursor: reviewCursor.current })
      .then((bundle) => {
        setReviewBundle((current) => {
          const seen = new Set((current?.reviews ?? []).map((review) => review.id));
          const reviews = [...(current?.reviews ?? []), ...bundle.reviews.filter((review) => !seen.has(review.id))];
          const last = reviews[reviews.length - 1];
          reviewCursor.current = last ? { id: last.id, createdAt: last.created_at } : reviewCursor.current;
          return {
            reviews,
            summary: bundle.summary,
            mine: bundle.mine ?? current?.mine ?? null,
          };
        });
        setReviewsHasMore(bundle.reviews.length === 20);
      })
      .catch(() => {
        setReviewError('Could not load reviews');
      })
      .finally(() => {
        setIsLoadingMoreReviews(false);
      });
  };

  const handleSaveReview = async (rating: number, body: string) => {
    if (!user?.id || reviewRestaurant.length < 2) return;
    setIsSavingReview(true);
    try {
      await saveRestaurantReview({
        userId: user.id,
        restaurantName: reviewRestaurant,
        city: user.city,
        rating,
        body,
        displayName: user.display_name || 'Diner',
        receiptId: typeof receiptId === 'string' ? receiptId : undefined,
      });
      setReviewAttempt((attempt) => attempt + 1);
    } catch (err) {
      showAlert('Error', writeFailureMessage(err, 'Could not save your review'));
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleDeleteReview = async () => {
    if (!user?.id || !reviewBundle?.mine) return;
    setIsSavingReview(true);
    try {
      await deleteRestaurantReview(reviewBundle.mine.id, user.id, reviewRestaurant);
      setReviewAttempt((attempt) => attempt + 1);
    } catch (err) {
      showAlert('Error', 'Could not remove your review');
    } finally {
      setIsSavingReview(false);
    }
  };

  useEffect(() => {
    if (!isViewMode || savedItems.length === 0 || !receipt?.restaurant_name) {
      setTagGroups((current) => (current.length === 0 ? current : []));
      setTagError(null);
      setIsLoadingTags(false);
      return;
    }

    let cancelled = false;
    setIsLoadingTags(true);
    setTagError(null);
    const items = savedItems;
    fetchItemTagContext(
      receipt.restaurant_name,
      items.map((item) => ({ id: item.id, itemName: item.item_name })),
      user?.id
    )
      .then((context) => {
        if (cancelled) return;
        const groups = new Map<string, { lineItemId: string; itemName: string; ids: string[] }>();
        for (const item of items) {
          const key = normalizeTag(item.item_name);
          const existing = groups.get(key);
          if (existing) {
            existing.ids.push(item.id);
          } else {
            groups.set(key, { lineItemId: item.id, itemName: item.item_name, ids: [item.id] });
          }
        }
        setTagGroups(
          [...groups.values()].map((group) => ({
            lineItemId: group.lineItemId,
            itemName: group.itemName,
            chips: mergeItemTags({
              localTags: context.tags.filter((tag) => group.ids.includes(tag.line_item_id)),
              tallies: context.tallies.filter(
                (tally) => normalizeTag(tally.item_name) === normalizeTag(group.itemName)
              ),
              myVotes: context.votes.filter(
                (vote) => normalizeTag(vote.item_name) === normalizeTag(group.itemName)
              ),
              suggestions: SUGGESTED_ITEM_TAGS,
            }),
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setTagError('Could not load item tags');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTags(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isViewMode, receipt?.restaurant_name, savedItems, user?.id, tagAttempt]);

  const outlookName = (isViewMode ? receipt?.restaurant_name : restaurantName)?.trim() ?? '';
  const outlookCity = isViewMode ? receipt?.location_city : city || user?.city;

  useEffect(() => {
    if (outlookName.length < 2) {
      setRestaurantTrend(null);
      setItemTrends((current) => (current.length === 0 ? current : []));
      setOutlookError(null);
      setIsLoadingOutlook(false);
      return;
    }

    let cancelled = false;
    setIsLoadingOutlook(true);
    setOutlookError(null);
    const quotes = isViewMode
      ? savedItems.map((item) => ({ itemName: item.item_name, price: Number(item.price) }))
      : draftItems.map((item) => ({ itemName: item.item_name, price: item.price }));

    fetchPriceOutlookData(outlookName, outlookCity)
      .then((data) => {
        if (cancelled) return;
        setRestaurantTrend(buildRestaurantTrend(data.history, data.medians));
        setItemTrends(buildItemTrends(data.history, data.medians, quotes));
      })
      .catch(() => {
        if (!cancelled) setOutlookError('Could not load price trends');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingOutlook(false);
      });

    return () => {
      cancelled = true;
    };
  }, [outlookName, outlookCity, outlookAttempt, isViewMode, savedItems, draftItems]);

  const handleTagVote = async (itemName: string, chip: TagChip, vote: 1 | -1) => {
    if (!user?.id || !receipt?.restaurant_name) return;
    try {
      const next = chip.myVote === vote ? 0 : vote;
      await setItemTagVote({
        userId: user.id,
        restaurantName: receipt.restaurant_name,
        itemName,
        tag: chip.tag,
        vote: next,
      });
      setTagAttempt((attempt) => attempt + 1);
    } catch (err) {
      showAlert('Error', 'Could not save that vote');
    }
  };

  const handleAddTag = async (itemName: string, lineItemId: string, tag: string) => {
    if (!user?.id || !receipt?.restaurant_name) return;
    if (!isValidTag(tag)) {
      showAlert('Error', 'Tags need 1 to 24 characters');
      return;
    }
    try {
      await createItemTag(lineItemId, tag);
      await setItemTagVote({
        userId: user.id,
        restaurantName: receipt.restaurant_name,
        itemName,
        tag,
        vote: 1,
      });
      setTagAttempt((attempt) => attempt + 1);
    } catch (err) {
      showAlert('Error', 'Could not add that tag');
    }
  };

  const loadReceipt = async (id: string, options?: { silent?: boolean }) => {
    const generation = ++loadGeneration.current;
    const isCurrent = () => generation === loadGeneration.current;
    if (!options?.silent) {
      setIsLoadingReceipt(true);
      setLoadError(null);
      setLineItemError(null);
    }
    try {
      const data = await fetchReceipt(id);
      if (!isCurrent()) return;
      if (isUnfinishedDraft(data)) {
        if (!editingDraftRef.current) {
          editingDraftRef.current = true;
          const photo =
            typeof data.image_url === 'string' ? storagePathFromReference(data.image_url) : null;
          if (photo) setStoredPath(photo);
          setRestaurantName(draftRestaurantInput(data.restaurant_name));
          setCity(data.location_city?.trim() || user?.city || '');
          setReceiptDate(receiptDateInput(data.receipt_date));
          setSubtotal(draftAmountInput(data.subtotal));
          setTax(draftAmountInput(data.tax));
          setTip('');
          setTotal(draftAmountInput(data.total));
          setCalories(draftAmountInput(data.total_calories));
          setEditingDraft(true);
        }
        try {
          const items = await fetchLineItems(id);
          if (!isCurrent()) return;
          if (items.length > 0) {
            setDraftItems(
              items.map((item) => ({
                key: item.id,
                id: item.id,
                item_name: item.item_name,
                price: asNumber(item.price),
                quantity: item.quantity,
                calories: item.calories ?? null,
              })),
            );
          }
        } catch {
          // Draft items are optional. The diner can add them on this form.
        }
        return;
      }
      setReceipt(data);
      try {
        const items = await fetchLineItems(id);
        if (!isCurrent()) return;
        setSavedItems(items);
        setLineItemError(null);
      } catch (err) {
        if (!isCurrent()) return;
        if (!options?.silent) {
          setSavedItems([]);
          setLineItemError('Could not load line items');
        }
      }
    } catch (err) {
      if (!isCurrent()) return;
      if (!options?.silent) setLoadError('Failed to load receipt');
    } finally {
      // The newest load owns the spinner. A silent reload that superseded
      // the first fetch is the current generation; the first fetch is not.
      if (isCurrent()) setIsLoadingReceipt(false);
    }
  };

  const handleAddItem = async () => {
    const name = itemName.trim();
    const price = parseFloat(itemPrice);
    const quantity = parseInt(itemQuantity, 10);
    const typedCalories = itemCalories.trim() ? parseInt(itemCalories, 10) : null;
    if (!name || !(price >= 0) || !(quantity > 0) || Number.isNaN(price)) {
      showAlert('Error', 'Enter an item name, price, and quantity');
      return;
    }
    if (price < 0 || quantity < 0 || (typedCalories != null && typedCalories < 0)) {
      showAlert('Error', 'Amounts cannot be negative');
      return;
    }

    const nutrition = await getNutritionData(name);
    const lowConfidence = nutrition?.confidence === 'low';
    const catalogCalories = nutrition && !lowConfidence ? nutrition.calories * quantity : null;
    const typed = typedCalories != null && !Number.isNaN(typedCalories);
    const resolvedCalories = typed ? typedCalories : catalogCalories;
    const calorieSource = calorieSourceFromLookup(typed ? nutrition : lowConfidence ? null : nutrition, typed);
    if (editingItemKey) {
      setDraftItems((current) =>
        current.map((item) =>
          item.key === editingItemKey
            ? {
                ...item,
                item_name: name,
                price,
                quantity,
                calories: resolvedCalories ?? item.calories,
                calorieSource: calorieSource ?? item.calorieSource ?? null,
                matchedFood: nutrition?.description ?? item.matchedFood ?? null,
                nutritionConfidence: nutrition?.confidence ?? item.nutritionConfidence ?? null,
                pendingCalories: !typed && lowConfidence && nutrition ? nutrition.calories * quantity : null,
              }
            : item
        )
      );
      setEditingItemKey(null);
      setItemHint(nutrition || typed ? null : 'No calorie match. Enter calories.');
      setItemName('');
      setItemPrice('');
      setItemQuantity('1');
      setItemCalories('');
      return;
    }
    itemKey.current += 1;
    setDraftItems((current) => [
      ...current,
      {
        key: `item-${itemKey.current}`,
        item_name: name,
        price,
        quantity,
        calories: resolvedCalories,
        calorieSource,
        matchedFood: nutrition?.description ?? null,
        nutritionConfidence: nutrition?.confidence ?? null,
        pendingCalories: !typed && lowConfidence && nutrition ? nutrition.calories * quantity : null,
      },
    ]);

    let hint = nutrition || typed ? null : 'No calorie match. Enter calories.';
    try {
      const median = await fetchItemMedian(name, restaurantName, user?.city);
      if (median?.average_price != null && median.sample_count > 0) {
        const typical = `Typical price ${formatCurrency(Number(median.average_price))} (${median.sample_count} scans)`;
        hint = hint ? `${hint}. ${typical}` : typical;
      }
    } catch (err) {
      // Typical price is optional. The item is still added.
    }

    setItemHint(hint);
    setItemName('');
    setItemPrice('');
    setItemQuantity('1');
    setItemCalories('');
  };

  const handleRemoveItem = useCallback((key: string) => {
    setDraftItems((current) => current.filter((item) => item.key !== key));
    setEditingItemKey((current) => (current === key ? null : current));
  }, []);

  const handleEditItem = useCallback(
    (key: string) => {
      const item = draftItems.find((row) => row.key === key);
      if (!item) return;
      setEditingItemKey(key);
      setItemName(item.item_name);
      setItemPrice(String(item.price));
      setItemQuantity(String(item.quantity));
      setItemCalories(item.calories != null ? String(item.calories) : '');
    },
    [draftItems]
  );

  const renderDraftItem = useCallback(
    ({ item }: { item: DraftLineItem }) => (
      <View style={styles.itemRow}>
        <View style={styles.itemCopy}>
          <Text style={styles.itemName}>
            {item.quantity}× {item.item_name}
          </Text>
          <Text style={styles.itemMeta}>
            {formatCurrency(item.price)}
            {item.calories != null ? `, ${item.calories} cal` : ', calories unknown'}
          </Text>
          {item.calorieSource ? (
            <Text
              testID={`results-calorie-source-${item.key}`}
              style={styles.itemSource}
              accessibilityLabel={calorieSourceLabel(item.calorieSource).full}
            >
              {calorieSourceLabel(item.calorieSource).short}
            </Text>
          ) : null}
          {item.pendingCalories != null && item.matchedFood ? (
            <View testID={`results-low-confidence-${item.key}`} style={styles.lowConfidenceBox}>
              <Text style={styles.itemSource}>
                Low-confidence match: {item.matchedFood} ({item.pendingCalories} cal)
              </Text>
              <View style={styles.lowConfidenceActions}>
                <TouchableOpacity
                  testID={`results-accept-match-${item.key}`}
                  onPress={() =>
                    setDraftItems((current) =>
                      current.map((row) =>
                        row.key === item.key
                          ? {
                              ...row,
                              calories: row.pendingCalories ?? row.calories,
                              calorieSource: 'estimated',
                              pendingCalories: null,
                            }
                          : row,
                      ),
                    )
                  }
                >
                  <Text style={styles.useComputedText}>Accept match</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`results-clear-match-${item.key}`}
                  onPress={() =>
                    setDraftItems((current) =>
                      current.map((row) =>
                        row.key === item.key
                          ? { ...row, pendingCalories: null, matchedFood: null, nutritionConfidence: null }
                          : row,
                      ),
                    )
                  }
                >
                  <Text style={styles.removeText}>Clear match</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : item.matchedFood && item.nutritionConfidence ? (
            <Text testID={`results-matched-food-${item.key}`} style={styles.itemSource}>
              USDA: {item.matchedFood}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          testID={`results-edit-item-${item.key}`}
          onPress={() => handleEditItem(item.key)}
        >
          <Text style={styles.editItemText}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`results-remove-${item.key}`}
          onPress={() => handleRemoveItem(item.key)}
        >
          <Text style={styles.removeText}>Remove</Text>
        </TouchableOpacity>
      </View>
    ),
    [handleEditItem, handleRemoveItem]
  );

  const renderSavedItem = useCallback(
    ({ item }: { item: LineItem }) => (
      <View style={styles.itemRow}>
        <View style={styles.itemCopy}>
          <Text style={styles.itemName}>
            {item.quantity}× {item.item_name}
          </Text>
          <Text style={styles.itemMeta}>
            {formatCurrency(item.price)}
            {item.calories != null ? `, ${item.calories} cal` : ''}
          </Text>
        </View>
      </View>
    ),
    []
  );

  // In view mode, use the fetched receipt's score; in edit mode, compute live
  const viewScore = receipt?.calories_per_dollar ?? 0;
  const editScore = calculateValueScore(
    parseInt(calories) || 0,
    parseFloat(total) || 0
  );
  const valueScore = isViewMode ? viewScore : editScore;

  const lookupDuplicates = async (): Promise<{
    matches: PossibleDuplicateReceipt[];
    imageHash: string | null;
  }> => {
    let createdAt = new Date().toISOString();
    let storedCity = city || user?.city || '';
    let imageHash: string | null = pendingImageHash;
    try {
      const current = await fetchReceipt(receiptId as string);
      createdAt = current?.created_at || createdAt;
      storedCity = city || current?.location_city || storedCity;
      if (!imageHash && current?.image_hash) imageHash = current.image_hash;
    } catch {
      // The duplicate check can still run from the form values.
    }
    if (!imageHash && typeof imageUri === 'string' && imageUri.length > 0) {
      imageHash = await hashReceiptImage(imageUri);
    }
    const review = resolveReviewValues({
      restaurantName,
      city,
      date: receiptDate,
      subtotal,
      tax,
      tip,
      total,
      calories,
      items: draftItems,
    });
    const matches = await findPossibleDuplicateReceipts({
      restaurantName: review.restaurantName,
      city: review.city || storedCity,
      total: review.total,
      createdAt,
      receiptDate: receiptDate.trim() || null,
      imageHash,
      excludeReceiptId: receiptId as string,
    });
    return { matches, imageHash };
  };

  const reviewInput = {
    restaurantName,
    city,
    date: receiptDate,
    subtotal,
    tax,
    tip,
    total,
    calories,
    items: draftItems,
  };
  const taxAmount = parseFloat(tax) || 0;
  const tipAmount = parseFloat(tip) || 0;
  const enteredTotal = parseFloat(total);
  const totals = computedReceiptTotal(draftItems, taxAmount, tipAmount, scanDiscount);
  const showMismatch =
    !isViewMode &&
    draftItems.length > 0 &&
    Number.isFinite(enteredTotal) &&
    totalsMismatch(draftItems, taxAmount, tipAmount, enteredTotal, scanDiscount);
  const dateError = !isViewMode ? validateReceiptDate(receiptDate) : null;
  const dateWarning = !isViewMode ? receiptDateWarning(receiptDate) : null;

  const persistDraftCorrections = async () => {
    if (!receiptId || !user?.id || editingSaved || isViewMode) return;
    if (typeof updateDraftReceipt !== 'function') return;
    try {
      await updateDraftReceipt(receiptId as string, user.id, {
        restaurantName,
        locationCity: city,
        subtotal: parseFloat(subtotal) || totals.itemsTotal,
        tax: taxAmount,
        ...(dateError ? {} : { receiptDate: receiptDate.trim() || null }),
      });
    } catch {
      // Leaving the form still keeps the unfinished draft.
    }
  };

  const handleSave = async (skipDuplicateCheck = false) => {
    const validationError = validateReceiptReview(reviewInput);
    if (validationError) {
      setSaveShake((value) => value + 1);
      showAlert('Error', validationError);
      return;
    }
    if (showMismatch && !mismatchConfirmed) {
      showAlert('Error', 'Items do not add up to the printed total. Confirm the printed total before saving.');
      return;
    }
    if (dateNeedsConfirm && !dateConfirmed) {
      showAlert('Error', 'Check the date before saving.');
      return;
    }

    if (!receiptId || !user?.id) return;

    const review = resolveReviewValues(reviewInput);

    setIsLoading(true);
    try {
      let imageHash = pendingImageHash;
      if (!skipDuplicateCheck) {
        try {
          const lookup = await lookupDuplicates();
          imageHash = lookup.imageHash;
          setPendingImageHash(imageHash);
          if (lookup.matches.length > 0) {
            setDuplicateMatches(lookup.matches);
            setIsLoading(false);
            return;
          }
        } catch {
          // Offline or a failed check must not block saving.
        }
      }

      setDuplicateMatches([]);
      const queuedItems = draftItems.map((item) => ({
        item_name: item.item_name,
        price: item.price,
        quantity: item.quantity,
        calories: item.calories,
      }));
      const queuePayload = {
        clientRequestId: clientRequestIdRef.current,
        userId: user.id,
        draftReceiptId: receiptId as string,
        restaurantName: review.restaurantName,
        locationCity: review.city || user.city || '',
        subtotal: review.subtotal,
        tax: review.tax,
        total: review.total,
        totalCalories: review.calories,
        receiptDate: review.date || null,
        imageHash,
        imageUri: typeof imageUri === 'string' ? imageUri : null,
        lineItems: queuedItems,
      };

      const queueAndLeave = async () => {
        try {
          await queueReceiptSave(queuePayload);
        } catch (queueError) {
          const message =
            queueError instanceof Error && queueError.message === SCAN_QUEUE_STORAGE_UNAVAILABLE
              ? SCAN_QUEUE_STORAGE_UNAVAILABLE
              : 'Could not keep this receipt on the device. Stay here and try again when you are online.';
          showAlert('Error', message);
          return;
        }
        showAlert(
          'Pending sync',
          'This receipt is saved on this device and will sync when you are back online.',
          [{ text: 'OK', onPress: () => router.replace('/(tabs)/history') }],
        );
      };

      if (!isOnline()) {
        await queueAndLeave();
        return;
      }

      try {
        await saveReceipt(receiptId as string, user.id, {
          restaurantName: review.restaurantName,
          subtotal: review.subtotal,
          tax: review.tax,
          total: review.total,
          totalCalories: review.calories,
          locationCity: review.city || user.city,
          imageHash,
          receiptDate: review.date || null,
          clientRequestId: clientRequestIdRef.current,
        });
      } catch (saveError) {
        if (isQueueableReceiptSaveFailure(saveError)) {
          await queueAndLeave();
          return;
        }
        throw saveError;
      }
      await refreshUser();

      let photoNote = '';
      if (!storedPath && typeof imageUri === 'string' && imageUri.length > 0) {
        try {
          const path = await retryReceiptPhoto(user.id, receiptId as string, imageUri);
          setStoredPath(path);
        } catch {
          photoNote = ' The photo could not be stored.';
        }
      }

      const openSaved = (firstCity: boolean) => {
        if (isManualEntry) setCompletedManualReceipt(receiptId as string);
        router.replace({
          pathname: '/(tabs)/results',
          params: { receiptId: receiptId as string, firstCityScan: firstCity ? '1' : '' },
        });
      };
      let firstCity = false;
      try {
        const history = await fetchReceiptHistory(user.id, { limit: 50 });
        firstCity = isFirstScanInCity(
          history,
          review.city || user.city || '',
          receiptId as string,
        );
      } catch {
        firstCity = false;
      }
      const finish = (title: string, message: string) => {
        setShowSaveSuccess(true);
        showAlert(title, message, [{ text: 'OK', onPress: () => openSaved(firstCity) }]);
      };

      // The receipt row is saved. Stay on this form while items are written,
      // and keep it here if that write fails so the same list can be retried.
      // replaceReceiptLineItems commits the whole item list or leaves the old one.
      setEditingDraft(false);
      editingDraftRef.current = false;
      const syncItems = editingSaved || draftItems.length > 0;
      if (syncItems) setEditingSaved(true);

      if (syncItems) {
        try {
          await replaceReceiptLineItems(
            receiptId as string,
            draftItems.map((item) => ({
              ...(item.id ? { id: item.id } : {}),
              item_name: item.item_name,
              price: item.price,
              quantity: item.quantity,
              calories: item.calories,
            }))
          );
        } catch {
          showAlert(
            'Receipt saved',
            'The total was saved, but the items were not. Stay here and save again to retry.'
          );
          return;
        }
      }

      setEditingSaved(false);
      setEditingItemKey(null);
      finish('Success', `Receipt saved!${photoNote}`);
    } catch (error) {
      showAlert('Error', 'Failed to save receipt');
    } finally {
      setIsLoading(false);
    }
  };

  const beginSavedEdit = () => {
    if (!receipt || typeof receiptId !== 'string') return;
    setRestaurantName(receipt.restaurant_name);
    setCity(receipt.location_city?.trim() || user?.city || '');
    setReceiptDate(receiptDateInput(receipt.receipt_date));
    setSubtotal(draftAmountInput(receipt.subtotal));
    setTax(draftAmountInput(receipt.tax));
    setTip(draftAmountInput(impliedTip(asNumber(receipt.subtotal), asNumber(receipt.tax), asNumber(receipt.total))));
    setTotal(draftAmountInput(receipt.total));
    setCalories(draftAmountInput(receipt.total_calories));
    setCaloriesEdited(true);
    setDraftItems(
      savedItems.map((item) => ({
        key: item.id,
        id: item.id,
        item_name: item.item_name,
        price: asNumber(item.price),
        quantity: item.quantity,
        calories: item.calories ?? null,
      }))
    );
    const photo =
      typeof receipt.image_url === 'string' ? storagePathFromReference(receipt.image_url) : null;
    if (photo) setStoredPath(photo);
    setEditingItemKey(null);
    setEditingSaved(true);
  };

  const handleDelete = () => {
    if (typeof receiptId !== 'string' || isDiscarding) return;
    showAlert('Delete receipt', 'This receipt and its photo will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setIsDiscarding(true);
            try {
              await deleteOwnReceipt(receiptId);
              router.replace('/(tabs)');
            } catch {
              showAlert('Error', 'Could not delete this receipt');
              setIsDiscarding(false);
            }
          })();
        },
      },
    ]);
  };

  const handleDiscard = () => {
    if (typeof receiptId !== 'string' || isDiscarding) return;
    showAlert(
      'Discard scan',
      'This unfinished scan and its photo will be deleted.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setIsDiscarding(true);
              try {
                await deleteOwnReceipt(receiptId);
                router.replace('/(tabs)');
              } catch {
                showAlert('Error', 'Could not discard this scan');
                setIsDiscarding(false);
              }
            })();
          },
        },
      ]
    );
  };

  const handleShare = async () => {
    if (isSharing) return;
    const name = isViewMode
      ? receipt?.restaurant_name ?? 'a restaurant'
      : restaurantName.trim() || 'a restaurant';
    const message = `I scored ${valueScore.toFixed(0)} calories per dollar at ${name} on BiteBack.`;

    setIsSharing(true);
    try {
      if (user?.id && receiptId) {
        try {
          await createPost(user.id, {
            receiptId: receiptId as string,
            caption: message,
          });
        } catch (err) {
          showAlert(
            'Share',
            writeFailureMessage(
              err,
              'Could not post this score to BiteBack. You can still share it from your phone.'
            )
          );
        }
      }

      try {
        await Share.share({ message });
      } catch (err) {
        // User cancelled — no action needed
      }
    } finally {
      setIsSharing(false);
    }
  };

  const hasInput = isViewMode
    ? valueScore > 0
    : parseFloat(total) > 0 && parseInt(calories) > 0;

  // Loading state for view mode
  if (isViewMode && isLoadingReceipt) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator size="large" color={COLORS.white} style={styles.centerLoader} />
      </SafeAreaView>
    );
  }

  if (isViewMode && loadError) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerState}>
          <Text style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity
            onPress={() => loadReceipt(receiptId as string)}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.back()} style={styles.backLink}>
            <Text style={styles.backLinkText}>Go back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <SuccessMark visible={showSaveSuccess} testID="results-save-success" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        onScroll={({ nativeEvent }) => {
          const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
          if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 80) {
            loadMoreReviews();
          }
        }}
        scrollEventThrottle={16}
      >
        <FirstCityScanNote
          visible={firstCityScan === '1'}
          city={receipt?.location_city || city}
        />
        <View style={styles.header}>
          <TouchableOpacity
            testID="results-back"
            onPress={() => {
              if (editingSaved) {
                setEditingSaved(false);
                setEditingItemKey(null);
                setDraftItems([]);
                return;
              }
              void persistDraftCorrections().finally(() => router.back());
            }}
          >
            {isViewMode ? (
              <Icon name="back" size={24} color={COLORS.white} />
            ) : (
              <Icon name="close" size={24} color={COLORS.white} />
            )}
          </TouchableOpacity>
          <Text style={styles.title}>
            {isViewMode ? receipt?.restaurant_name ?? 'Receipt' : 'Review receipt'}
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        {!isViewMode ? (
          <Text testID="results-review-banner" style={styles.photoMissing}>
            Check the receipt before saving. Scores and crowd prices wait until you confirm.
          </Text>
        ) : null}
        {!isViewMode && isScanningReceipt ? (
          <View testID="results-scan-loading" style={styles.scanStatus}>
            <ActivityIndicator color={COLORS.white} />
            <Text style={styles.photoMissing}>Reading receipt...</Text>
          </View>
        ) : null}
        {!isViewMode && scanMessage ? (
          <View>
            <Text testID="results-scan-fallback" style={styles.photoMissing}>
              {scanMessage}
            </Text>
            <TouchableOpacity
              testID="results-scan-retry"
              onPress={() => {
                scanAppliedRef.current = false;
                setScanMessage(null);
                setScanNeedsPremium(false);
                setScanAttempt((value) => value + 1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Retry reading receipt"
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Retry scan</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {!isViewMode && extractionWarning ? (
          <View testID="results-extraction-warning" style={styles.mismatchCard}>
            <Text style={styles.mismatchText}>{extractionWarning}</Text>
            {retakeRecommended ? (
              <TouchableOpacity
                testID="results-retake-photo"
                onPress={() => router.push('/(tabs)/scan')}
                accessibilityRole="button"
                accessibilityLabel="Retake receipt photo"
              >
                <Text style={styles.useComputedText}>Retake photo</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {!isViewMode && scanNeedsPremium ? (
          <TouchableOpacity
            testID="results-premium-link"
            onPress={() => router.push('/(tabs)/paywall')}
            accessibilityRole="button"
            accessibilityLabel="Go premium for more scans"
            style={styles.premiumLink}
          >
            <Text style={styles.premiumLinkText}>Go premium for more scans</Text>
          </TouchableOpacity>
        ) : null}
        {editingDraft ? (
          <Text testID="results-draft-banner" style={styles.photoMissing}>
            Unfinished scan. Save it to keep the score, or discard it and its photo.
          </Text>
        ) : null}

        <ReceiptPhoto
          localUri={!isViewMode && typeof imageUri === 'string' ? imageUri : undefined}
          storagePath={
            isViewMode ? receipt?.image_url ?? undefined : storedPath || undefined
          }
        />
        {!isViewMode && !storedPath && !isDemoMode() && !isManualEntry ? (
          <Text testID="results-photo-missing" style={styles.photoMissing}>
            The photo could not be stored yet. Saving will try again.
          </Text>
        ) : null}

        {isViewMode && receipt ? (
          // Read-only view of receipt data
          <View style={styles.viewSection}>
            <View style={styles.viewRow}>
              <Text style={styles.viewLabel}>Restaurant</Text>
              <Text style={styles.viewValue}>{receipt.restaurant_name}</Text>
            </View>
            {receipt.location_city ? (
              <View style={styles.viewRow}>
                <Text style={styles.viewLabel}>City</Text>
                <Text style={styles.viewValue}>{receipt.location_city}</Text>
              </View>
            ) : null}
            {receipt.receipt_date || receipt.created_at ? (
              <View style={styles.viewRow}>
                <Text style={styles.viewLabel}>Date</Text>
                <Text testID="results-view-date" style={styles.viewValue}>
                  {receiptDisplayDate(receipt.receipt_date, receipt.created_at)}
                </Text>
              </View>
            ) : null}
            {receipt.restaurant_name.trim().length >= 2 ? (
              <TouchableOpacity
                testID="results-restaurant-page"
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/restaurant',
                    params: {
                      name: receipt.restaurant_name,
                      city: receipt.location_city ?? '',
                    },
                  })
                }
              >
                <Text style={styles.restaurantLink}>Restaurant page</Text>
              </TouchableOpacity>
            ) : null}
            <View style={styles.viewRow}>
              <Text style={styles.viewLabel}>Total</Text>
              <Text style={styles.viewValue}>{formatCurrency(receipt.total)}</Text>
            </View>
            <View style={styles.viewRow}>
              <Text style={styles.viewLabel}>Calories</Text>
              <Text style={styles.viewValue}>{receipt.total_calories} cal</Text>
            </View>
            {lineItemError ? <Text style={styles.itemHint}>{lineItemError}</Text> : null}
            {savedItems.length > 0 ? (
              <FlatList
                data={savedItems}
                keyExtractor={(item) => item.id}
                renderItem={renderSavedItem}
                scrollEnabled={false}
              />
            ) : null}
          </View>
        ) : (
          // Edit form for new receipts
          <View style={styles.form}>
            <View style={styles.formGroup}>
              <Text style={styles.label}>Restaurant Name *</Text>
              <TextInput
                testID="results-restaurant"
                accessibilityLabel="Restaurant name"
                style={styles.input}
                placeholder="e.g., McDonald's"
                placeholderTextColor={COLORS.gray400}
                value={restaurantName}
                onChangeText={setRestaurantName}
                maxLength={80}
                editable={!isLoading}
              />
            </View>

            <View style={styles.formRow}>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>City</Text>
                <TextInput
                  testID="results-city"
                  accessibilityLabel="City"
                  style={styles.input}
                  placeholder="City"
                  placeholderTextColor={COLORS.gray400}
                  value={city}
                  onChangeText={setCity}
                  maxLength={80}
                  editable={!isLoading}
                />
              </View>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>Date</Text>
                <TextInput
                  testID="results-date"
                  accessibilityLabel="Receipt date"
                  style={styles.input}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={COLORS.gray400}
                  value={receiptDate}
                  onChangeText={(value) => {
                    setReceiptDate(value);
                    if (dateNeedsConfirm) setDateConfirmed(true);
                  }}
                  editable={!isLoading}
                />
                {dateError ? (
                  <Text testID="results-date-error" style={styles.dateError}>
                    {dateError}
                  </Text>
                ) : dateNeedsConfirm && !dateConfirmed ? (
                  <View>
                    <Text testID="results-date-check" style={styles.dateWarning}>
                      Check the date. The scan could not confirm it.
                    </Text>
                    <TouchableOpacity
                      testID="results-confirm-date"
                      accessibilityLabel="Confirm receipt date"
                      onPress={() => setDateConfirmed(true)}
                    >
                      <Text style={styles.useComputedText}>Date looks right</Text>
                    </TouchableOpacity>
                  </View>
                ) : dateWarning ? (
                  <Text testID="results-date-warning" style={styles.dateWarning}>
                    {dateWarning}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.formRow}>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>Subtotal</Text>
                <TextInput
                  testID="results-subtotal"
                  accessibilityLabel="Subtotal"
                  style={styles.input}
                  placeholder="0.00"
                  placeholderTextColor={COLORS.gray400}
                  value={subtotal}
                  onChangeText={setSubtotal}
                  keyboardType="decimal-pad"
                  editable={!isLoading}
                />
              </View>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>Tax</Text>
                <TextInput
                  testID="results-tax"
                  accessibilityLabel="Tax"
                  style={styles.input}
                  placeholder="0.00"
                  placeholderTextColor={COLORS.gray400}
                  value={tax}
                  onChangeText={setTax}
                  keyboardType="decimal-pad"
                  editable={!isLoading}
                />
              </View>
            </View>

            <View style={styles.formRow}>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>Tip</Text>
                <TextInput
                  testID="results-tip"
                  accessibilityLabel="Tip"
                  style={styles.input}
                  placeholder="0.00"
                  placeholderTextColor={COLORS.gray400}
                  value={tip}
                  onChangeText={setTip}
                  keyboardType="decimal-pad"
                  editable={!isLoading}
                />
              </View>
              <View style={[styles.formGroup, styles.formGroupHalf]}>
                <Text style={styles.label}>Total</Text>
                <TextInput
                  testID="results-total"
                  accessibilityLabel="Total"
                  style={styles.input}
                  placeholder="0.00"
                  placeholderTextColor={COLORS.gray400}
                  value={total}
                  onChangeText={setTotal}
                  keyboardType="decimal-pad"
                  editable={!isLoading}
                />
              </View>
            </View>

            {scanDiscount > 0 ? (
              <Text testID="results-scan-discount" style={styles.dateWarning}>
                Discount {formatCurrency(scanDiscount)} is included in the printed total.
              </Text>
            ) : null}

            {scanConsistency === 'inconsistent' && !extractionWarning ? (
              <Text testID="results-scan-consistency" style={styles.dateWarning}>
                The scan totals did not add up. Check each item before saving. The printed total is kept.
              </Text>
            ) : null}

            {showMismatch ? (
              <View testID="results-mismatch-hint" style={styles.mismatchCard}>
                <Text style={styles.mismatchText}>
                  Items, tax, and tip add up to {formatCurrency(totals.computedTotal)}, not{' '}
                  {formatCurrency(enteredTotal)}. The printed total stays unless you change it.
                </Text>
                <TouchableOpacity
                  testID="results-use-computed-total"
                  accessibilityLabel="Use computed total"
                  onPress={() => setTotal(String(totals.computedTotal))}
                >
                  <Text style={styles.useComputedText}>Use computed total</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="results-confirm-mismatch"
                  accessibilityLabel="Confirm printed total"
                  onPress={() => setMismatchConfirmed(true)}
                >
                  <Text style={styles.useComputedText}>
                    {mismatchConfirmed ? 'Printed total confirmed' : 'Confirm printed total'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.formGroup}>
              <Text style={styles.label}>Items</Text>
              <TextInput
                testID="results-item-name"
                accessibilityLabel="Item name"
                style={styles.input}
                placeholder="e.g., Big Mac"
                placeholderTextColor={COLORS.gray400}
                value={itemName}
                onChangeText={setItemName}
                maxLength={80}
                editable={!isLoading}
              />
              <View style={styles.formRow}>
                <TextInput
                  testID="results-item-price"
                  accessibilityLabel="Item price"
                  style={[styles.input, styles.itemField]}
                  placeholder="Price"
                  placeholderTextColor={COLORS.gray400}
                  value={itemPrice}
                  onChangeText={setItemPrice}
                  keyboardType="decimal-pad"
                  editable={!isLoading}
                />
                <TextInput
                  testID="results-item-quantity"
                  accessibilityLabel="Item quantity"
                  style={[styles.input, styles.itemField]}
                  placeholder="Qty"
                  placeholderTextColor={COLORS.gray400}
                  value={itemQuantity}
                  onChangeText={setItemQuantity}
                  keyboardType="number-pad"
                  editable={!isLoading}
                />
                <TextInput
                  testID="results-item-calories"
                  accessibilityLabel="Item calories"
                  style={[styles.input, styles.itemField]}
                  placeholder="Cal"
                  placeholderTextColor={COLORS.gray400}
                  value={itemCalories}
                  onChangeText={setItemCalories}
                  keyboardType="number-pad"
                  editable={!isLoading}
                />
              </View>
              <TouchableOpacity
                testID="results-add-item"
                style={styles.addItemButton}
                onPress={handleAddItem}
                disabled={isLoading}
              >
                <Text style={styles.addItemText}>{editingItemKey ? 'Update item' : 'Add Item'}</Text>
              </TouchableOpacity>
              {itemHint ? <Text style={styles.itemHint}>{itemHint}</Text> : null}
              <FlatList
                data={draftItems}
                keyExtractor={(item) => item.key}
                renderItem={renderDraftItem}
                scrollEnabled={false}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Total Calories *</Text>
              <TextInput
                testID="results-calories"
                accessibilityLabel="Total calories"
                style={styles.input}
                placeholder="0"
                placeholderTextColor={COLORS.gray400}
                value={calories}
                onChangeText={(value) => {
                  setCaloriesEdited(true);
                  setCalories(value);
                }}
                keyboardType="number-pad"
                editable={!isLoading}
              />
              {unknownCalories ? (
                <Text testID="results-unknown-calories" style={styles.dateWarning}>
                  Some items have unknown calories. They are not counted as 0. Enter calories or accept a match.
                </Text>
              ) : null}
            </View>
          </View>
        )}

        {hasInput && (
          <View style={styles.preview}>
            <View style={styles.scoreCard}>
              {bitterScore ? (
                <BitterScaleBadge score={bitterScore} testID="results-bitter-scale" hero />
              ) : (
                <View testID="results-bitter-empty" style={styles.bitterEmpty}>
                  <Text style={styles.scoreLabel}>Score</Text>
                  <Text style={styles.bitterEmptyText}>No score yet</Text>
                </View>
              )}
              <Text testID="results-cal-per-dollar" style={styles.scoreValueSecondary}>
                {valueScore.toFixed(0)}
              </Text>
              <Text style={styles.scoreUnit}>calories per dollar</Text>
              <CalorieEstimateNotice />
            </View>
          </View>
        )}

        {outlookName.length >= 2 ? (
          <PriceOutlook
            restaurantTrend={restaurantTrend}
            itemTrends={itemTrends}
            isLoading={isLoadingOutlook}
            error={outlookError}
            onRetry={() => setOutlookAttempt((attempt) => attempt + 1)}
          />
        ) : null}

        {reviewRestaurant.length >= 2 ? (
          <RestaurantReviews
            reviews={reviewBundle?.reviews ?? []}
            summary={reviewBundle?.summary ?? { count: 0, averageRating: null, capped: false }}
            mine={reviewBundle?.mine ?? null}
            isLoading={isLoadingReviews}
            isSaving={isSavingReview}
            error={reviewError}
            hasMore={reviewsHasMore}
            isLoadingMore={isLoadingMoreReviews}
            onRetry={() => setReviewAttempt((attempt) => attempt + 1)}
            onLoadMore={loadMoreReviews}
            onSubmit={handleSaveReview}
            onDelete={handleDeleteReview}
            currentUserId={user?.id}
            onReport={setReportReview}
            onOpenAuthor={(userId) =>
              router.push({ pathname: '/(tabs)/diner', params: { userId } })
            }
          />
        ) : null}

        {isViewMode && receipt && asNumber(receipt.total) > 0 ? (
          <VerdictCard
            userId={user?.id}
            restaurantName={receipt.restaurant_name}
            city={receipt.location_city}
            receiptId={receipt.id}
          />
        ) : null}

        {isViewMode && receipt && asNumber(receipt.total) > 0 ? (
          <MealRatingCard
            key={receipt.id}
            meal={mealRatings.find((row) => row.line_item_id == null) ?? null}
            itemRatings={mealRatings.filter((row) => row.line_item_id != null)}
            lineItems={savedItems}
            isLoading={isLoadingRatings}
            isSaving={isSavingRating}
            error={ratingError}
            onRetry={() => setRatingAttempt((attempt) => attempt + 1)}
            onSaveMeal={(input: MealRatingInput) => {
              if (!user?.id || typeof receiptId !== 'string') return;
              setIsSavingRating(true);
              void saveMealRating({
                userId: user.id,
                receiptId,
                taste: input.taste,
                quality: input.quality,
                portion: input.portion,
                wouldOrderAgain: input.wouldOrderAgain,
                note: input.note,
              })
                .then(() => setRatingAttempt((attempt) => attempt + 1))
                .catch((err) => {
                  const message = writeFailureMessage(err, 'Could not save your rating');
                  if (isRateLimitError(err)) setRatingError(message);
                  else showAlert('Error', message);
                })
                .finally(() => setIsSavingRating(false));
            }}
            onSaveItem={(lineItemId: string, input: MealRatingInput) => {
              if (!user?.id || typeof receiptId !== 'string') return;
              setIsSavingRating(true);
              void saveMealRating({
                userId: user.id,
                receiptId,
                lineItemId,
                taste: input.taste,
                quality: input.quality,
                portion: input.portion,
                wouldOrderAgain: input.wouldOrderAgain,
                note: input.note,
              })
                .then(() => setRatingAttempt((attempt) => attempt + 1))
                .catch((err) => {
                  const message = writeFailureMessage(err, 'Could not save your rating');
                  if (isRateLimitError(err)) setRatingError(message);
                  else showAlert('Error', message);
                })
                .finally(() => setIsSavingRating(false));
            }}
          />
        ) : null}

        {isViewMode ? (
          <ItemTags
            groups={tagGroups}
            isLoading={isLoadingTags}
            error={tagError}
            onRetry={() => setTagAttempt((attempt) => attempt + 1)}
            onVote={handleTagVote}
            onAdd={handleAddTag}
          />
        ) : null}

        {duplicateMatches.length > 0 && !isViewMode ? (
          <View testID="results-duplicate-warning" style={styles.duplicateCard}>
            <Text style={styles.duplicateTitle}>Looks like you already saved this receipt</Text>
            {duplicateMatches.map((match) => (
              <View key={match.id} style={styles.duplicateMatch}>
                <Text testID="results-duplicate-restaurant" style={styles.duplicateMatchText}>
                  {match.restaurant_name}
                </Text>
                <Text testID="results-duplicate-total" style={styles.duplicateMatchText}>
                  {formatCurrency(match.total)}
                </Text>
                <Text testID="results-duplicate-date" style={styles.duplicateMatchMeta}>
                  {formatDate(match.created_at)}
                </Text>
                <TouchableOpacity
                  testID="results-duplicate-view"
                  onPress={() =>
                    router.push({ pathname: '/(tabs)/results', params: { receiptId: match.id } })
                  }
                >
                  <Text style={styles.duplicateViewText}>View existing receipt</Text>
                </TouchableOpacity>
              </View>
            ))}
            <View style={styles.duplicateActions}>
              <TouchableOpacity
                testID="results-duplicate-cancel"
                style={[styles.button, styles.shareButton]}
                onPress={() => setDuplicateMatches([])}
              >
                <Text style={[styles.buttonText, styles.shareButtonText]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="results-duplicate-save-anyway"
                style={[styles.button, styles.saveButton]}
                onPress={() => {
                  void handleSave(true);
                }}
              >
                <Text style={styles.buttonText}>Save anyway</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View style={styles.buttonContainer}>
          {!isViewMode && editingDraft && typeof receiptId === 'string' ? (
            <TouchableOpacity
              testID="results-discard"
              style={[styles.button, styles.discardButton, isDiscarding && styles.buttonDisabled]}
              onPress={handleDiscard}
              disabled={isDiscarding || isLoading}
            >
              <Text style={[styles.buttonText, styles.discardButtonText]}>Discard scan</Text>
            </TouchableOpacity>
          ) : null}
          {!isViewMode && (
            <ErrorShake trigger={saveShake}>
            <PressableScale
              testID="results-save"
              haptic="light"
              style={[styles.button, styles.saveButton, isLoading && styles.buttonDisabled]}
              onPress={() => {
                void handleSave();
              }}
              disabled={isLoading || isDiscarding}
            >
              {isLoading ? (
                <ActivityIndicator color={COLORS.dark} />
              ) : (
                <>
                  <Icon name="check" size={20} color={COLORS.dark} />
                  <Text style={styles.buttonText}>Confirm and save</Text>
                </>
              )}
            </PressableScale>
            </ErrorShake>
          )}

          {isViewMode ? (
            <>
              <TouchableOpacity
                testID="results-edit"
                style={[styles.button, styles.shareButton]}
                onPress={beginSavedEdit}
              >
                <Text style={[styles.buttonText, styles.shareButtonText]}>Edit receipt</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="results-delete"
                style={[styles.button, styles.discardButton, isDiscarding && styles.buttonDisabled]}
                onPress={handleDelete}
                disabled={isDiscarding}
              >
                <Text style={[styles.buttonText, styles.discardButtonText]}>Delete receipt</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="results-share"
                style={[styles.button, styles.shareButton]}
                disabled={isLoading || !hasInput || isSharing}
                onPress={handleShare}
              >
                <Icon name="share" size={20} color={COLORS.gray300} />
                <Text style={[styles.buttonText, styles.shareButtonText]}>
                  {isSharing ? 'Sharing' : 'Share'}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      </ScrollView>
      <ReportSheet
        visible={reportReview != null}
        title="Report this review"
        onCancel={() => setReportReview(null)}
        onSubmit={(reason: ContentReportReason, note: string) => {
          if (!user?.id || !reportReview) return;
          const target = reportReview;
          setReportReview(null);
          showAlert('Submit report', 'Send this report for review?', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Report',
              onPress: () => {
                void (async () => {
                  try {
                    await submitContentReport({
                      reporterId: user.id,
                      targetType: 'review',
                      targetId: target.id,
                      reason,
                      note,
                    });
                    showAlert('Report sent', 'Thanks. We will review this.');
                    setReviewAttempt((attempt) => attempt + 1);
                  } catch (err) {
                    showAlert('Error', writeFailureMessage(err, 'Could not send this report'));
                  }
                })();
              },
            },
          ]);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
  },
  centerLoader: {
    flex: 1,
    justifyContent: 'center',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.lg,
  },
  errorText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    marginTop: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  retryText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  backLink: {
    marginTop: THEME.spacing.md,
  },
  backLinkText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.lg,
  },
  title: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 24,
  },
  photoMissing: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginBottom: THEME.spacing.md,
  },
  premiumLink: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    marginBottom: THEME.spacing.md,
  },
  premiumLinkText: {
    color: COLORS.link,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  viewSection: {
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  viewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  viewLabel: {
    fontSize: THEME.fonts.base,
    color: COLORS.gray400,
  },
  viewValue: {
    fontSize: THEME.fonts.base,
    fontWeight: '600',
    color: COLORS.white,
  },
  restaurantLink: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
    marginTop: THEME.spacing.xs,
  },
  form: {
    marginBottom: THEME.spacing.lg,
  },
  formGroup: {
    marginBottom: THEME.spacing.md,
  },
  formGroupHalf: {
    flex: 1,
  },
  formRow: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
  },
  label: {
    fontSize: THEME.fonts.base,
    fontWeight: '600',
    color: COLORS.white,
    marginBottom: THEME.spacing.sm,
  },
  input: {
    backgroundColor: COLORS.gray800,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  itemField: {
    flex: 1,
    marginTop: THEME.spacing.sm,
  },
  addItemButton: {
    marginTop: THEME.spacing.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  addItemText: {
    color: COLORS.link,
    fontWeight: '600',
    fontSize: THEME.fonts.sm,
  },
  itemHint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.sm,
  },
  mismatchCard: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.warning,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  mismatchText: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  useComputedText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  dateError: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  scanStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  dateWarning: {
    color: COLORS.warning,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  lowConfidenceBox: {
    marginTop: THEME.spacing.xs,
    gap: THEME.spacing.xs,
  },
  lowConfidenceActions: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  itemCopy: {
    flex: 1,
  },
  itemName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  itemMeta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  itemSource: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.xs,
    marginTop: THEME.spacing.xs,
  },
  removeText: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  editItemText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  preview: {
    marginBottom: THEME.spacing.lg,
  },
  scoreCard: {
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.lg,
    padding: THEME.spacing.lg,
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  scoreLabel: {
    fontSize: THEME.fonts.lg,
    color: COLORS.gray400,
    marginBottom: THEME.spacing.sm,
  },
  scoreValue: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.bold,
    marginBottom: THEME.spacing.sm,
  },
  scoreValueSecondary: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
    marginTop: THEME.spacing.md,
    fontVariant: ['tabular-nums'],
  },
  bitterEmpty: {
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  bitterEmptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  scoreUnit: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
    marginBottom: THEME.spacing.md,
  },
  scoreDescription: {
    marginTop: THEME.spacing.md,
  },
  scoreBadge: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.full,
  },
  badgeText: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
  },
  duplicateCard: {
    backgroundColor: COLORS.gray800,
    borderWidth: 2,
    borderColor: COLORS.warning,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  duplicateTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  duplicateMatch: {
    gap: THEME.spacing.xs,
    paddingVertical: THEME.spacing.sm,
  },
  duplicateMatchText: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  duplicateMatchMeta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  duplicateViewText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
    marginTop: THEME.spacing.xs,
  },
  duplicateActions: {
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  buttonContainer: {
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    gap: THEME.spacing.sm,
  },
  saveButton: {
    backgroundColor: COLORS.primary,
  },
  shareButton: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: COLORS.hairline,
  },
  discardButton: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: COLORS.danger,
  },
  discardButtonText: {
    color: COLORS.danger,
  },
  buttonText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.lg,
  },
  shareButtonText: {
    color: COLORS.link,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
