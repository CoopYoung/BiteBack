import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';
import { PressableScale } from '@/components/PressableScale';
import { SuccessMark } from '@/components/SuccessMark';
import { SPRING_TOGGLE, hapticSelection, useReduceMotion } from '@/lib/motion';
import { COLORS, THEME } from '@/constants/colors';
import {
  MEAL_RATING_NOTE_MAX,
  hasRatingDimension,
  type MealRating,
  type MealRatingInput,
} from '@/lib/ratings';
import { isScoreLimitError } from '@/lib/scoreLimits';
import type { LineItem } from '@/types';

const SCORES = [1, 2, 3, 4, 5] as const;
const DIMENSIONS = [
  { key: 'taste', label: 'Taste' },
  { key: 'quality', label: 'Quality' },
  { key: 'portion', label: 'Portion' },
] as const;

interface DraftRating {
  taste: number | null;
  quality: number | null;
  portion: number | null;
  wouldOrderAgain: boolean | null;
  note: string;
}

interface MealRatingCardProps {
  meal: MealRating | null;
  itemRatings: MealRating[];
  lineItems: LineItem[];
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  onRetry: () => void;
  onSaveMeal: (input: MealRatingInput) => void;
  onSaveItem: (lineItemId: string, input: MealRatingInput) => void;
}

function draftFrom(rating: MealRating | null): DraftRating {
  return {
    taste: rating?.taste ?? null,
    quality: rating?.quality ?? null,
    portion: rating?.portion ?? null,
    wouldOrderAgain: rating?.would_order_again ?? null,
    note: rating?.note ?? '',
  };
}

function ScoreRow({
  label,
  value,
  prefix,
  disabled,
  onChange,
}: {
  label: string;
  value: number | null;
  prefix: string;
  disabled: boolean;
  onChange: (score: number) => void;
}) {
  const reduceMotion = useReduceMotion();
  return (
    <View style={styles.scoreRow}>
      <Text style={styles.scoreLabel}>{label}</Text>
      <FlatList
        data={SCORES}
        horizontal
        scrollEnabled={false}
        keyExtractor={(score) => String(score)}
        renderItem={({ item: score }) => {
          const selected = value != null && score <= value;
          return (
            <RatingScoreButton
              score={score}
              selected={selected}
              active={value === score}
              disabled={disabled}
              reduceMotion={reduceMotion}
              goingUp={value == null || score > (value ?? 0)}
              testID={`${prefix}-${score}`}
              accessibilityLabel={`${label} ${score} of 5`}
              onPress={() => {
                hapticSelection();
                onChange(score);
              }}
            />
          );
        }}
      />
    </View>
  );
}

function RatingScoreButton({
  score,
  selected,
  active,
  disabled,
  reduceMotion,
  goingUp,
  testID,
  accessibilityLabel,
  onPress,
}: {
  score: number;
  selected: boolean;
  active: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  goingUp: boolean;
  testID: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!selected || reduceMotion || !goingUp) {
      scale.set(1);
      return;
    }
    scale.set(0.86);
    scale.set(
      withDelay(
        (score - 1) * 40,
        withSpring(1, { ...SPRING_TOGGLE, reduceMotion: ReduceMotion.System }),
      ),
    );
  }, [goingUp, reduceMotion, scale, score, selected]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View style={animated}>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={styles.scoreButton}
      >
        <Text style={[styles.scoreMark, selected ? styles.scoreOn : styles.scoreOff]}>
          {score}
        </Text>
      </PressableScale>
    </Animated.View>
  );
}

function RatingEditor({
  prefix,
  draft,
  disabled,
  saveLabel,
  onChange,
  onSave,
}: {
  prefix: string;
  draft: DraftRating;
  disabled: boolean;
  saveLabel: string;
  onChange: (next: DraftRating) => void;
  onSave: () => void;
}) {
  const canSave = hasRatingDimension(draft);
  return (
    <View>
      {DIMENSIONS.map((dimension) => (
        <ScoreRow
          key={dimension.key}
          label={dimension.label}
          value={draft[dimension.key]}
          prefix={`${prefix}-${dimension.key}`}
          disabled={disabled}
          onChange={(score) => onChange({ ...draft, [dimension.key]: score })}
        />
      ))}
      <TouchableOpacity
        testID={`${prefix}-again`}
        accessibilityRole="button"
        accessibilityLabel="Would order again"
        accessibilityState={{ selected: draft.wouldOrderAgain === true, disabled }}
        disabled={disabled}
        onPress={() =>
          onChange({
            ...draft,
            wouldOrderAgain: draft.wouldOrderAgain === true ? false : true,
          })
        }
        style={[styles.again, draft.wouldOrderAgain === true ? styles.againOn : null]}
      >
        <Text style={styles.againText}>
          {draft.wouldOrderAgain === true
            ? 'Would order again'
            : draft.wouldOrderAgain === false
              ? 'Would not order again'
              : 'Would order again?'}
        </Text>
      </TouchableOpacity>
      <TextInput
        testID={`${prefix}-note`}
        accessibilityLabel="Optional rating note"
        style={styles.note}
        placeholder="Optional note"
        placeholderTextColor={COLORS.gray400}
        value={draft.note}
        maxLength={MEAL_RATING_NOTE_MAX}
        editable={!disabled}
        onChangeText={(note) => onChange({ ...draft, note })}
      />
      <PressableScale
        testID={`${prefix}-save`}
        haptic="light"
        accessibilityRole="button"
        accessibilityLabel={saveLabel}
        disabled={disabled || !canSave}
        onPress={onSave}
        style={[styles.save, disabled || !canSave ? styles.saveDisabled : null]}
      >
        <Text style={styles.saveText}>{saveLabel}</Text>
      </PressableScale>
    </View>
  );
}

export function MealRatingCard({
  meal,
  itemRatings,
  lineItems,
  isLoading,
  isSaving,
  error,
  onRetry,
  onSaveMeal,
  onSaveItem,
}: MealRatingCardProps) {
  const [editing, setEditing] = useState(meal == null);
  const [mealDraft, setMealDraft] = useState<DraftRating>(draftFrom(meal));
  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemDrafts, setItemDrafts] = useState<Record<string, DraftRating>>({});
  const [showSavedMark, setShowSavedMark] = useState(false);

  // Saving an item rating refetches the whole-meal rating as well. Only
  // reset the editor when the whole-meal rating itself has changed.
  useEffect(() => {
    setMealDraft(draftFrom(meal));
    setEditing(meal == null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    meal?.id,
    meal?.receipt_id,
    meal?.taste,
    meal?.quality,
    meal?.portion,
    meal?.would_order_again,
    meal?.note,
    meal?.updated_at,
  ]);

  const ratingsByItem = useMemo(() => {
    const map = new Map<string, MealRating>();
    for (const rating of itemRatings) {
      if (rating.line_item_id) map.set(rating.line_item_id, rating);
    }
    return map;
  }, [itemRatings]);

  const startEdit = () => {
    setMealDraft(draftFrom(meal));
    setEditing(true);
  };

  if (isLoading) {
    return (
      <View style={styles.card} testID="meal-rating-card">
        <ActivityIndicator color={COLORS.white} />
      </View>
    );
  }

  return (
    <View style={styles.card} testID="meal-rating-card">
      <SuccessMark visible={showSavedMark && meal != null} testID="meal-rating-success" />
      <Text style={styles.title}>Rate this meal</Text>
      {error ? (
        <View style={styles.errorBlock}>
          {isScoreLimitError(error) ? (
            <View testID="meal-rating-limit-note" style={styles.limitNote}>
              <Text style={styles.limitNoteText}>{error}</Text>
            </View>
          ) : (
            <>
              <Text style={styles.error}>{error}</Text>
              <TouchableOpacity testID="meal-rating-retry" onPress={onRetry}>
                <Text style={styles.retry}>Retry</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : null}

      {!editing && meal ? (
        <View testID="meal-rating-saved">
          <Text style={styles.savedLine}>
            Taste {meal.taste ?? 'none'}, Quality {meal.quality ?? 'none'}, Portion {meal.portion ?? 'none'}
          </Text>
          {meal.would_order_again != null ? (
            <Text style={styles.savedMeta}>
              {meal.would_order_again ? 'Would order again' : 'Would not order again'}
            </Text>
          ) : null}
          {meal.note ? <Text style={styles.savedMeta}>{meal.note}</Text> : null}
          <TouchableOpacity testID="meal-rating-edit" onPress={startEdit}>
            <Text style={styles.retry}>Edit rating</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <RatingEditor
          prefix="meal-rating"
          draft={mealDraft}
          disabled={isSaving}
          saveLabel={meal ? 'Save changes' : 'Save rating'}
          onChange={setMealDraft}
          onSave={() => {
            setShowSavedMark(true);
            onSaveMeal({
              taste: mealDraft.taste,
              quality: mealDraft.quality,
              portion: mealDraft.portion,
              wouldOrderAgain: mealDraft.wouldOrderAgain,
              note: mealDraft.note,
            });
          }}
        />
      )}

      {lineItems.length > 0 ? (
        <View style={styles.items}>
          <TouchableOpacity
            testID="meal-rating-items-toggle"
            accessibilityRole="button"
            accessibilityLabel="Rate individual items"
            onPress={() => setItemsOpen((open) => !open)}
          >
            <Text style={styles.retry}>{itemsOpen ? 'Hide item ratings' : 'Rate items'}</Text>
          </TouchableOpacity>
          {itemsOpen ? (
            <FlatList
              data={lineItems}
              scrollEnabled={false}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => {
                const existing = ratingsByItem.get(item.id) ?? null;
                const draft = itemDrafts[item.id] ?? draftFrom(existing);
                return (
                  <View style={styles.itemBlock} testID={`meal-rating-item-${item.id}`}>
                    <Text style={styles.itemName}>{item.item_name}</Text>
                    <RatingEditor
                      prefix={`meal-rating-item-${item.id}`}
                      draft={draft}
                      disabled={isSaving}
                      saveLabel={existing ? 'Save item changes' : 'Save item rating'}
                      onChange={(next) =>
                        setItemDrafts((current) => ({ ...current, [item.id]: next }))
                      }
                      onSave={() =>
                        onSaveItem(item.id, {
                          taste: draft.taste,
                          quality: draft.quality,
                          portion: draft.portion,
                          wouldOrderAgain: draft.wouldOrderAgain,
                          note: draft.note,
                        })
                      }
                    />
                  </View>
                );
              }}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    marginTop: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: THEME.spacing.sm,
  },
  scoreLabel: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    width: 72,
  },
  scoreButton: {
    minWidth: THEME.minTouch,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: THEME.spacing.xs,
  },
  scoreMark: {
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  scoreOn: {
    color: COLORS.link,
  },
  scoreOff: {
    color: COLORS.gray500,
  },
  again: {
    marginTop: THEME.spacing.sm,
    minHeight: THEME.minTouch,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    justifyContent: 'center',
  },
  againOn: {
    backgroundColor: COLORS.surfaceOverlay,
  },
  againText: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  note: {
    marginTop: THEME.spacing.sm,
    backgroundColor: COLORS.surfaceRaised,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.sm,
    fontSize: THEME.fonts.sm,
  },
  save: {
    marginTop: THEME.spacing.sm,
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    minHeight: THEME.minTouch,
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveDisabled: {
    opacity: 0.5,
  },
  saveText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
  },
  savedLine: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  savedMeta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  retry: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    marginTop: THEME.spacing.sm,
  },
  errorBlock: {
    gap: THEME.spacing.xs,
  },
  error: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
  },
  limitNote: {
    backgroundColor: COLORS.surfaceRaised,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  limitNoteText: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.regular,
  },
  items: {
    marginTop: THEME.spacing.sm,
  },
  itemBlock: {
    marginTop: THEME.spacing.md,
    paddingTop: THEME.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  itemName: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
});
