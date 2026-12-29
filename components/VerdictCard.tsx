import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  fetchOwnRestaurantVerdict,
  fetchRestaurantVerdictTally,
  saveRestaurantVerdict,
} from '@/lib/api';
import { writeFailureMessage } from '@/lib/writeErrors';
import { showToast } from '@/lib/toast';
import {
  emptyVerdictTally,
  VERDICT_NOTE_MAX,
  verdictLabel,
  type RestaurantVerdict,
  type VerdictKind,
  type VerdictTally,
} from '@/lib/verdicts';
import { COLORS, THEME } from '@/constants/colors';
import { PressableScale } from '@/components/PressableScale';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING_TOGGLE, hapticLight, useReduceMotion } from '@/lib/motion';

interface VerdictCardProps {
  userId?: string;
  restaurantName: string;
  city?: string | null;
  receiptId?: string | null;
}

export function VerdictCard({ userId, restaurantName, city, receiptId }: VerdictCardProps) {
  const [tally, setTally] = useState<VerdictTally>(emptyVerdictTally());
  const [mine, setMine] = useState<RestaurantVerdict | null>(null);
  const [note, setNote] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReduceMotion();
  const goScale = useSharedValue(1);
  const avoidScale = useSharedValue(1);

  const load = useCallback(async () => {
    if (restaurantName.trim().length < 2) return;
    setIsLoading(true);
    setError(null);
    try {
      const [nextTally, own] = await Promise.all([
        fetchRestaurantVerdictTally(restaurantName, city),
        userId ? fetchOwnRestaurantVerdict(userId, restaurantName, city) : Promise.resolve(null),
      ]);
      setTally(nextTally);
      setMine(own);
      setNote(own?.caption ?? '');
    } catch {
      setError('Could not load Go / Avoid');
    } finally {
      setIsLoading(false);
    }
  }, [city, restaurantName, userId]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  const handleSave = useCallback(
    (verdict: VerdictKind) => {
      if (!userId || isSaving) return;
      setIsSaving(true);
      void (async () => {
        try {
          const saved = await saveRestaurantVerdict({
            userId,
            verdict,
            note,
            receiptId,
            restaurantName,
            city,
          });
          setMine(saved);
          setNote(saved.caption ?? '');
          setAttempt((value) => value + 1);
          hapticLight();
          showToast('success', verdict === 'go' ? 'Marked Go' : 'Marked Avoid');
          if (!reduceMotion) {
            const target = verdict === 'go' ? goScale : avoidScale;
            target.set(1.06);
            target.set(withSpring(1, { ...SPRING_TOGGLE, reduceMotion: ReduceMotion.System }));
          }
        } catch (err) {
          showToast('error', writeFailureMessage(err, 'Could not save your verdict'));
        } finally {
          setIsSaving(false);
        }
      })();
    },
    [avoidScale, city, goScale, isSaving, note, receiptId, reduceMotion, restaurantName, userId],
  );

  const goStyle = useAnimatedStyle(() => ({ transform: [{ scale: goScale.get() }] }));
  const avoidStyle = useAnimatedStyle(() => ({ transform: [{ scale: avoidScale.get() }] }));

  if (restaurantName.trim().length < 2) return null;

  return (
    <View style={styles.card} testID="verdict-card">
      <Text style={styles.title}>Go or Avoid</Text>
      {isLoading ? (
        <ActivityIndicator color={COLORS.white} />
      ) : error ? (
        <View style={styles.errorBlock}>
          <Text style={styles.error}>{error}</Text>
          <TouchableOpacity testID="verdict-retry" onPress={() => setAttempt((value) => value + 1)}>
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <Text testID="verdict-tally" style={styles.tally}>
            {tally.totalCount === 0
              ? 'No Go or Avoid verdicts yet. Be the first to mark this restaurant.'
              : `${tally.goCount} Go, ${tally.avoidCount} Avoid, ${tally.goPct ?? 0}% Go`}
          </Text>
          {userId ? (
            <>
              <View style={styles.actions}>
                <Animated.View style={[styles.choiceWrap, goStyle]}>
                <PressableScale
                  testID="verdict-go"
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="Mark Go"
                  style={[styles.choice, mine?.verdict === 'go' ? styles.choiceGo : null]}
                  onPress={() => handleSave('go')}
                  disabled={isSaving}
                >
                  <Text style={[styles.choiceText, mine?.verdict === 'go' ? styles.choiceTextOn : null]}>
                    Go
                  </Text>
                </PressableScale>
                </Animated.View>
                <Animated.View style={[styles.choiceWrap, avoidStyle]}>
                <PressableScale
                  testID="verdict-avoid"
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="Mark Avoid"
                  style={[styles.choice, mine?.verdict === 'avoid' ? styles.choiceAvoid : null]}
                  onPress={() => handleSave('avoid')}
                  disabled={isSaving}
                >
                  <Text
                    style={[styles.choiceText, mine?.verdict === 'avoid' ? styles.choiceTextOn : null]}
                  >
                    Avoid
                  </Text>
                </PressableScale>
                </Animated.View>
              </View>
              <TextInput
                testID="verdict-note"
                value={note}
                onChangeText={(value) => setNote(value.slice(0, VERDICT_NOTE_MAX))}
                placeholder="Optional note"
                placeholderTextColor={COLORS.gray500}
                maxLength={VERDICT_NOTE_MAX}
                style={styles.note}
              />
              {mine ? (
                <Text testID="verdict-mine" style={styles.mine}>
                  Your verdict: {verdictLabel(mine.verdict)}
                </Text>
              ) : (
                <Text style={styles.hint}>One verdict per restaurant. You can change it later.</Text>
              )}
            </>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  tally: {
    color: COLORS.gray200,
    fontSize: THEME.fonts.base,
  },
  actions: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  choiceWrap: {
    flex: 1,
  },
  choice: {
    minHeight: THEME.minTouch,
    borderWidth: 1,
    borderColor: COLORS.gray600,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceGo: {
    backgroundColor: COLORS.surfaceOverlay,
    borderColor: COLORS.gray500,
  },
  choiceAvoid: {
    backgroundColor: COLORS.danger,
    borderColor: COLORS.danger,
  },
  choiceText: {
    color: COLORS.white,
    fontWeight: '600',
  },
  choiceTextOn: {
    color: COLORS.white,
  },
  note: {
    borderWidth: 1,
    borderColor: COLORS.gray600,
    borderRadius: THEME.borderRadius.md,
    color: COLORS.white,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
  },
  mine: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
  },
  hint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  errorBlock: {
    gap: THEME.spacing.sm,
  },
  error: {
    color: COLORS.gray400,
  },
  retry: {
    color: COLORS.link,
    fontWeight: '600',
  },
});
