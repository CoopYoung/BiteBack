import { useMemo, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/Icon';
import { countryName, searchCountries, type CountryOption } from '@/lib/countries';
import {
  ONBOARDING_STEPS,
  isLastOnboardingStep,
  nextOnboardingStep,
  previousOnboardingStep,
} from '@/lib/onboarding';
import { COLORS, THEME } from '@/constants/colors';
import { AuroraBackdrop } from '@/components/AuroraBackdrop';

interface OnboardingFlowProps {
  initialCity?: string;
  initialCountry?: string | null;
  onSkip: () => void;
  onFinish: (input: { city: string; country: string | null; scanFirst: boolean }) => void;
}

const STEP_ICONS: IconName[] = ['camera', 'scale', 'compass', 'thumbsUp'];

export function OnboardingFlow({
  initialCity = '',
  initialCountry = null,
  onSkip,
  onFinish,
}: OnboardingFlowProps) {
  const [step, setStep] = useState(0);
  const [city, setCity] = useState(initialCity);
  const [country, setCountry] = useState(initialCountry ?? '');
  const [countryQuery, setCountryQuery] = useState('');
  const [isPickingCountry, setIsPickingCountry] = useState(false);
  const current = ONBOARDING_STEPS[step] ?? ONBOARDING_STEPS[0];
  const stepIcon = STEP_ICONS[step] ?? 'camera';
  const last = isLastOnboardingStep(step);
  const countries = useMemo(() => searchCountries(countryQuery), [countryQuery]);

  return (
    <SafeAreaView
      style={styles.overlay}
      testID="onboarding-flow"
      accessibilityViewIsModal
    >
      <AuroraBackdrop testID="onboarding-aurora" />
      <View style={styles.top}>
        <Text testID="onboarding-progress" style={styles.progress}>
          {step + 1} of {ONBOARDING_STEPS.length}
        </Text>
        <TouchableOpacity
          testID="onboarding-skip"
          onPress={onSkip}
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
        >
          <Text style={styles.skip}>Skip</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.stage, last ? null : styles.stageCenter]}>
      <View style={styles.card} accessible accessibilityLabel={`${current.title}. ${current.body}`}>
        <Icon name={stepIcon} size={40} color={COLORS.gray300} />
        <Text testID="onboarding-title" style={styles.title}>
          {current.title}
        </Text>
        <Text testID="onboarding-body" style={styles.body}>
          {current.body}
        </Text>
      </View>

      {last ? (
        <View style={styles.place}>
          <Text style={styles.placeLabel}>Where do you eat?</Text>
          <TextInput
            testID="onboarding-city"
            style={styles.input}
            value={city}
            onChangeText={setCity}
            maxLength={80}
            placeholder="City (optional)"
            placeholderTextColor={COLORS.gray400}
            accessibilityLabel="City"
          />
          <TouchableOpacity
            testID="onboarding-country-button"
            style={styles.input}
            onPress={() => setIsPickingCountry((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel={
              country ? 'Choose country, currently ' + countryName(country) : 'Choose country'
            }
          >
            <Text style={styles.countryButtonText}>
              {country ? `${countryName(country)} (${country})` : 'Country (optional)'}
            </Text>
          </TouchableOpacity>
          {isPickingCountry ? (
            <View style={styles.countryPicker}>
              <TextInput
                testID="onboarding-country-search"
                style={styles.input}
                value={countryQuery}
                onChangeText={setCountryQuery}
                placeholder="Search countries"
                placeholderTextColor={COLORS.gray400}
                accessibilityLabel="Search countries"
              />
              <FlatList
                testID="onboarding-country-list"
                data={countries}
                keyExtractor={(item: CountryOption) => item.code}
                style={styles.countryList}
                nestedScrollEnabled
                renderItem={({ item }) => (
                  <TouchableOpacity
                    testID={`onboarding-country-${item.code}`}
                    style={styles.countryRow}
                    onPress={() => {
                      setCountry(item.code);
                      setIsPickingCountry(false);
                      setCountryQuery('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name} ${item.code}`}
                  >
                    <Text style={styles.countryRowText}>
                      {item.name} ({item.code})
                    </Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      </View>

      <View style={styles.actions}>
        {step > 0 ? (
          <TouchableOpacity
            testID="onboarding-back"
            style={styles.secondary}
            onPress={() => setStep(previousOnboardingStep(step))}
            accessibilityRole="button"
            accessibilityLabel="Previous onboarding step"
          >
            <Text style={styles.secondaryText}>Back</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.secondary} />
        )}
        {last ? (
          <View style={styles.finishRow}>
            <TouchableOpacity
              testID="onboarding-finish"
              style={styles.secondary}
              onPress={() => onFinish({ city: city.trim(), country: country || null, scanFirst: false })}
              accessibilityRole="button"
              accessibilityLabel="Finish onboarding"
            >
              <Text style={styles.secondaryText}>Done</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="onboarding-scan"
              style={styles.primary}
              onPress={() => onFinish({ city: city.trim(), country: country || null, scanFirst: true })}
              accessibilityRole="button"
              accessibilityLabel="Scan your first receipt"
            >
              <Text style={styles.primaryText}>Scan first receipt</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            testID="onboarding-next"
            style={styles.primary}
            onPress={() => setStep(nextOnboardingStep(step))}
            accessibilityRole="button"
            accessibilityLabel="Next onboarding step"
          >
            <Text style={styles.primaryText}>Next</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.bg,
    zIndex: 20,
    paddingHorizontal: THEME.pagePadding,
    paddingBottom: THEME.spacing.md,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: THEME.minTouch,
    marginBottom: THEME.spacing.lg,
  },
  progress: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  skip: {
    color: COLORS.link,
    fontWeight: '600',
    fontSize: THEME.fonts.base,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
  },
  stage: {
    flex: 1,
  },
  stageCenter: {
    justifyContent: 'center',
  },
  card: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.lg,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.md,
    alignItems: 'center',
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  body: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  place: { marginTop: THEME.spacing.lg, gap: THEME.spacing.sm },
  placeLabel: { color: COLORS.white, fontWeight: '600', fontSize: THEME.fonts.base },
  input: {
    backgroundColor: COLORS.gray800,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
  },
  countryButtonText: { color: COLORS.white, fontSize: THEME.fonts.base },
  countryPicker: { gap: THEME.spacing.sm },
  countryList: { maxHeight: 160 },
  countryRow: { paddingVertical: THEME.spacing.sm },
  countryRowText: { color: COLORS.white, fontSize: THEME.fonts.base },
  actions: {
    marginTop: 'auto',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.md,
  },
  finishRow: { flexDirection: 'row', gap: THEME.spacing.sm, flex: 1, justifyContent: 'flex-end' },
  primary: {
    backgroundColor: COLORS.primary,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  primaryText: { color: COLORS.dark, fontWeight: THEME.weight.semibold },
  secondary: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
  },
  secondaryText: { color: COLORS.white, fontWeight: '600' },
});
