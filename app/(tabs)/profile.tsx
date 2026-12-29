import { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  TextInput,
  AccessibilityInfo,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { showAlert } from '@/lib/alert';
import {
  fetchUserBadges,
  updateUserProfile,
  exportUserData,
  deliverUserDataExport,
  isExportRateLimitError,
  deleteOwnAccount,
  fetchBestMeals,
  fetchRestaurantFavorites,
  fetchScanStreak,
  fetchWeekInReview,
  fetchIsModerator,
  subscribeToBadges,
  subscribeToOwnProfile,
} from '@/lib/api';
import type { RestaurantFavorite, WeekInReview } from '@/lib/api';
import { Badge } from '@/types';
import { dietFromText, formatDiet, parseDiet } from '@/lib/diet';
import { planLabel } from '@/lib/premium';
import { asNumber, formatCurrency } from '@/lib/utils';
import type { ShareMeal } from '@/lib/shareCard';
import { captureShareCard, sharePng, SHARE_CARD_ELEMENT_ID } from '@/lib/shareImage';
import { ShareCard } from '@/components/ShareCard';
import { COLORS, THEME } from '@/constants/colors';
import { countryName, searchCountries, type CountryOption } from '@/lib/countries';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { SettingSwitch } from '@/components/SettingSwitch';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut, refreshUser } = useAuth();
  const [badges, setBadges] = useState<Badge[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(user?.display_name ?? '');
  const [editCity, setEditCity] = useState(user?.city ?? '');
  const [editCountry, setEditCountry] = useState(user?.country ?? '');
  const [countryQuery, setCountryQuery] = useState('');
  const [isPickingCountry, setIsPickingCountry] = useState(false);
  const [editVegan, setEditVegan] = useState(false);
  const [editVegetarian, setEditVegetarian] = useState(false);
  const [editKeto, setEditKeto] = useState(false);
  const [editAllergies, setEditAllergies] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [meals, setMeals] = useState<ShareMeal[]>([]);
  const [mealError, setMealError] = useState<string | null>(null);
  const [week, setWeek] = useState<WeekInReview | null>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const [streak, setStreak] = useState<number | null>(null);
  const [streakError, setStreakError] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<RestaurantFavorite[]>([]);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [isSharingCard, setIsSharingCard] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<'idle' | 'progress' | 'success' | 'error'>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const cardRef = useRef<View>(null);
  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;

  const loadBadges = useCallback(async (options?: { silent?: boolean }) => {
    if (!user?.id) return;

    if (!options?.silent) setIsLoading(true);
    setError(null);
    try {
      const data = await fetchUserBadges(user.id);
      setBadges(data);
    } catch (err) {
      setError('Failed to load badges');
    } finally {
      if (!options?.silent) setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadBadges();
  }, [loadBadges]);

  useEffect(() => {
    if (!user?.id) {
      setIsModerator(false);
      return;
    }
    void fetchIsModerator()
      .then(setIsModerator)
      .catch(() => setIsModerator(false));
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const unsubscribe = subscribeToBadges(user.id, () => {
      showAlert('New badge', 'You just earned a badge.');
      loadBadges({ silent: true });
    });
    return unsubscribe;
  }, [user?.id, loadBadges]);

  useEffect(() => {
    if (!user?.id) return;
    return subscribeToOwnProfile(user.id, () => {
      if (!isEditingRef.current) refreshUser();
    });
  }, [user?.id]);

  useEffect(() => {
    setEditName(user?.display_name ?? '');
    setEditCity(user?.city ?? '');
    setEditCountry(user?.country ?? '');
    const diet = parseDiet(user?.dietary_preferences);
    setEditVegan(diet.vegan);
    setEditVegetarian(diet.vegetarian);
    setEditKeto(diet.keto);
    setEditAllergies(diet.allergies.join(', '));
  }, [user?.display_name, user?.city, user?.country, user?.dietary_preferences]);

  const loadMeals = useCallback(async () => {
    if (!user?.id) return;
    try {
      setMeals(await fetchBestMeals(user.id));
      setMealError(null);
    } catch {
      setMealError('Could not load your best meals');
    }
  }, [user?.id]);

  useEffect(() => {
    void loadMeals();
  }, [loadMeals]);

  const loadWeek = useCallback(async () => {
    if (!user?.id) return;
    try {
      setWeek(await fetchWeekInReview(user.id));
      setWeekError(null);
    } catch {
      setWeekError('Could not load this week');
    }
  }, [user?.id]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek]);

  const loadStreak = useCallback(async () => {
    if (!user?.id) return;
    try {
      setStreak(await fetchScanStreak(user.id));
      setStreakError(null);
    } catch {
      setStreakError('Could not load your streak');
    }
  }, [user?.id]);

  useEffect(() => {
    void loadStreak();
  }, [loadStreak]);

  const loadFavorites = useCallback(async () => {
    if (!user?.id) return;
    try {
      setFavorites(await fetchRestaurantFavorites(user.id));
      setFavoriteError(null);
    } catch {
      setFavoriteError('Could not load saved restaurants');
    }
  }, [user?.id]);

  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);

  const handleShareCard = async () => {
    if (meals.length === 0 || isSharingCard) return;
    setIsSharingCard(true);
    try {
      const uri = await captureShareCard(cardRef);
      await sharePng(uri);
    } catch {
      showAlert('Share', 'Could not create the share card');
    } finally {
      setIsSharingCard(false);
    }
  };

  const announceExportStatus = (message: string) => {
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  };

  const handleExport = async () => {
    if (!user?.id || isExporting) return;
    setIsExporting(true);
    setExportStatus('progress');
    setExportError(null);
    announceExportStatus('Preparing your export…');
    try {
      const data = await exportUserData(user.id);
      await deliverUserDataExport(data);
      setExportStatus('success');
      announceExportStatus('Export ready');
    } catch (err) {
      const message = isExportRateLimitError(err)
        ? 'You can export your data 3 times a day. Try again later.'
        : 'Could not export your data';
      setExportStatus('error');
      setExportError(message);
      announceExportStatus(message);
    } finally {
      setIsExporting(false);
    }
  };

  const performDeleteAccount = async () => {
    try {
      await deleteOwnAccount();
      await signOut();
      router.replace('/(auth)');
    } catch (err) {
      showAlert('Error', 'Could not delete your account');
    }
  };

  const handleDeleteAccount = () => {
    const message = 'This permanently deletes your scans, badges, and profile.';
    showAlert('Delete account', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void performDeleteAccount();
        },
      },
    ]);
  };

  const performSignOut = async () => {
    try {
      await signOut();
      router.replace('/(auth)');
    } catch (err) {
      showAlert('Error', 'Failed to sign out');
    }
  };

  const handleSignOut = () => {
    showAlert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', onPress: () => {} },
      { text: 'Sign Out', onPress: () => { void performSignOut(); } },
    ]);
  };

  const handleEditToggle = () => {
    if (isEditing) {
      // Cancel — reset fields
      setEditName(user?.display_name ?? '');
      setEditCity(user?.city ?? '');
      setEditCountry(user?.country ?? '');
      setCountryQuery('');
      setIsPickingCountry(false);
      const diet = parseDiet(user?.dietary_preferences);
      setEditVegan(diet.vegan);
      setEditVegetarian(diet.vegetarian);
      setEditKeto(diet.keto);
      setEditAllergies(diet.allergies.join(', '));
    }
    setIsEditing(!isEditing);
  };

  const handleSaveProfile = async () => {
    if (!user?.id) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      showAlert('Error', 'Display name cannot be empty');
      return;
    }

    setIsSaving(true);
    try {
      await updateUserProfile(user.id, {
        display_name: trimmedName,
        city: editCity.trim() || undefined,
        country: editCountry || null,
        dietary_preferences: dietFromText(
          { vegan: editVegan, vegetarian: editVegetarian, keto: editKeto },
          editAllergies,
        ),
      });
      await refreshUser();
      setIsEditing(false);
    } catch (err) {
      showAlert('Error', 'Failed to update profile');
    } finally {
      setIsSaving(false);
    }
  };

  const renderBadgeItem = useCallback(
    ({ item }: { item: Badge }) => (
      <View
        style={[
          styles.badgeItem,
          !item.earned && styles.badgeItemLocked,
        ]}
      >
        <View
          style={[
            styles.badgeIcon,
            !item.earned && styles.badgeIconLocked,
          ]}
        >
          <Icon name="trophy" size={24} color={item.earned ? COLORS.dark : COLORS.gray500} />
        </View>
        <Text style={styles.badgeName}>{item.name}</Text>
        {!item.earned && (
          <Text style={styles.locked}>Locked</Text>
        )}
      </View>
    ),
    []
  );

  const badgeKeyExtractor = useCallback((item: Badge) => item.id, []);

  const renderHeader = () => (
    <>
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {user?.display_name?.charAt(0).toUpperCase() || 'U'}
          </Text>
        </View>
        {isEditing ? (
          <View style={styles.editForm}>
            <TextInput
              testID="profile-name-input"
              style={styles.editInput}
              value={editName}
              onChangeText={setEditName}
              maxLength={64}
              placeholder="Display name"
              placeholderTextColor={COLORS.gray400}
              editable={!isSaving}
            />
            <TextInput
              testID="profile-city-input"
              style={styles.editInput}
              value={editCity}
              onChangeText={setEditCity}
              maxLength={80}
              placeholder="City (optional)"
              placeholderTextColor={COLORS.gray400}
              editable={!isSaving}
            />
            <TouchableOpacity
              testID="profile-country-button"
              style={styles.editInput}
              onPress={() => setIsPickingCountry((open) => !open)}
              disabled={isSaving}
            >
              <Text style={styles.countryButtonText}>
                {editCountry ? `${countryName(editCountry)} (${editCountry})` : 'Country (optional)'}
              </Text>
            </TouchableOpacity>
            {isPickingCountry ? (
              <View style={styles.countryPicker}>
                <TextInput
                  testID="profile-country-search"
                  style={styles.editInput}
                  value={countryQuery}
                  onChangeText={setCountryQuery}
                  placeholder="Search countries"
                  placeholderTextColor={COLORS.gray400}
                />
                <TouchableOpacity
                  testID="profile-country-clear"
                  onPress={() => {
                    setEditCountry('');
                    setIsPickingCountry(false);
                    setCountryQuery('');
                  }}
                >
                  <Text style={styles.countryClear}>Clear country</Text>
                </TouchableOpacity>
                <FlatList
                  testID="profile-country-list"
                  data={searchCountries(countryQuery)}
                  keyExtractor={(item: CountryOption) => item.code}
                  style={styles.countryList}
                  nestedScrollEnabled
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      testID={`profile-country-${item.code}`}
                      style={styles.countryRow}
                      onPress={() => {
                        setEditCountry(item.code);
                        setIsPickingCountry(false);
                        setCountryQuery('');
                      }}
                    >
                      <Text style={styles.countryRowText}>
                        {item.name} ({item.code})
                      </Text>
                    </TouchableOpacity>
                  )}
                />
              </View>
            ) : null}
            <View style={styles.dietRow}>
              <SettingSwitch
                testID="profile-diet-vegan"
                label="Vegan"
                value={editVegan}
                onValueChange={setEditVegan}
              />
              <SettingSwitch
                testID="profile-diet-vegetarian"
                label="Vegetarian"
                value={editVegetarian}
                onValueChange={setEditVegetarian}
              />
              <SettingSwitch
                testID="profile-diet-keto"
                label="Keto"
                value={editKeto}
                onValueChange={setEditKeto}
              />
            </View>
            <TextInput
              testID="profile-allergies"
              style={styles.editInput}
              value={editAllergies}
              onChangeText={setEditAllergies}
              placeholder="Allergies, separated by commas"
              placeholderTextColor={COLORS.gray400}
              editable={!isSaving}
            />
            <View style={styles.editActions}>
              <TouchableOpacity
                testID="profile-save"
                style={styles.editSaveButton}
                onPress={handleSaveProfile}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={COLORS.dark} />
                ) : (
                  <>
                    <Icon name="check" size={16} color={COLORS.dark} />
                    <Text style={styles.editSaveText}>Save</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.editCancelButton}
                onPress={handleEditToggle}
                disabled={isSaving}
              >
                <Icon name="close" size={16} color={COLORS.gray400} />
                <Text style={styles.editCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            <Text testID="profile-display-name" style={styles.username}>
              {user?.display_name || 'User'}
            </Text>
            <Text style={styles.email}>@{user?.username || 'username'}</Text>
            {user?.city ? (
              <Text style={styles.cityText}>{user.city}</Text>
            ) : null}
            {user?.country ? (
              <Text testID="profile-country" style={styles.cityText}>
                {countryName(user.country)}
              </Text>
            ) : null}
            <Text testID="profile-plan" style={styles.cityText}>
              {planLabel(user?.is_premium === true)}
            </Text>
            <Text testID="profile-plan-note" style={styles.cityText}>
              Premium checkout is not available yet.
            </Text>
            {formatDiet(parseDiet(user?.dietary_preferences)).length > 0 ? (
              <Text testID="profile-diet" style={styles.cityText}>
                {formatDiet(parseDiet(user?.dietary_preferences))}
              </Text>
            ) : null}
          </>
        )}
      </View>

      <View style={styles.statsGrid}>
        <View style={styles.statBox}>
          <Text style={styles.statNumber}>{user?.total_scans || 0}</Text>
          <Text style={styles.statName}>Scans</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statNumber}>{asNumber(user?.best_value_score).toFixed(0)}</Text>
          <Text style={styles.statName}>Best cal/$</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statNumber}>{badges.filter((b) => b.earned).length}</Text>
          <Text style={styles.statName}>Badges</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Streak</Text>
      {streakError ? (
        <View style={styles.errorState}>
          <Text style={styles.errorText}>{streakError}</Text>
          <TouchableOpacity testID="profile-streak-retry" onPress={() => { void loadStreak(); }} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : streak == null ? (
        <ActivityIndicator color={COLORS.primary} style={styles.weekSpinner} />
      ) : (
        <Text testID="profile-streak" style={styles.weekBest}>
          {streak === 1 ? '1 scored day' : `${streak} scored days`}
        </Text>
      )}

      <Text style={styles.sectionTitle}>Saved restaurants</Text>
      {favoriteError ? (
        <Text style={styles.errorText}>{favoriteError}</Text>
      ) : favorites.length === 0 ? (
        <Text testID="profile-favorites-empty" style={styles.weekBest}>
          Save a restaurant from its page.
        </Text>
      ) : (
        favorites.map((favorite) => (
          <ListRow
            key={favorite.restaurant_key}
            testID="profile-favorite"
            title={favorite.restaurant_name}
            onPress={() =>
              router.push({
                pathname: '/(tabs)/restaurant',
                params: { name: favorite.restaurant_name },
              })
            }
          />
        ))
      )}

      <View style={styles.insightsRow}>
        <ListRow
          testID="profile-insights"
          title="Monthly insights"
          subtitle="Budget, pace, and best-value meals"
          onPress={() => router.push('/(tabs)/insights')}
        />
        <ListRow
          testID="profile-notification-settings"
          title="Notification settings"
          accessibilityLabel="Notification settings"
          onPress={() => router.push({ pathname: '/(tabs)/notification-settings', params: { from: 'profile' } })}
        />
      </View>

      <Text style={styles.sectionTitle}>This week</Text>
      {weekError ? (
        <View style={styles.errorState}>
          <Text style={styles.errorText}>{weekError}</Text>
          <TouchableOpacity testID="profile-week-retry" onPress={() => { void loadWeek(); }} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : week ? (
        <View style={styles.weekBlock}>
          <View style={styles.weekStats}>
            <View style={styles.statBox}>
              <Text testID="profile-week-spent" style={styles.statNumber}>
                {formatCurrency(week.spent)}
              </Text>
              <Text style={styles.statName}>Spent</Text>
            </View>
            <View style={styles.statBox}>
              <Text testID="profile-week-score" style={styles.statNumber}>
                {asNumber(week.caloriesPerDollar).toFixed(0)}
              </Text>
              <Text style={styles.statName}>Cal/$</Text>
            </View>
          </View>
          <Text testID="profile-week-best" style={styles.weekBest}>
            {week.bestMeal
              ? `${week.bestMeal.restaurantName}, ${asNumber(week.bestMeal.caloriesPerDollar).toFixed(0)} cal/$`
              : 'No scored meals this week'}
          </Text>
        </View>
      ) : (
        <ActivityIndicator color={COLORS.primary} style={styles.weekSpinner} />
      )}

      <Text style={styles.sectionTitle}>Achievements</Text>

      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} />
      ) : error ? (
        <View style={styles.errorState}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={() => loadBadges()} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );

  const renderFooter = () => (
    <View style={styles.footerSection}>
      <View ref={cardRef} collapsable={false} nativeID={SHARE_CARD_ELEMENT_ID}>
        <ShareCard displayName={user?.display_name || 'Friend'} meals={meals} />
      </View>
      {mealError ? <Text style={styles.mealError}>{mealError}</Text> : null}
      <ListRow
        testID="profile-share-card"
        title="Share card"
        onPress={handleShareCard}
        disabled={meals.length === 0 || isSharingCard}
        showChevron={false}
        trailing={isSharingCard ? <ActivityIndicator color={COLORS.primary} /> : undefined}
      />

      <View style={styles.settingsList}>
      {isModerator ? (
        <>
          <ListRow
            testID="profile-moderation"
            title="Review queue"
            accessibilityLabel="Open review queue"
            onPress={() => router.push('/(tabs)/moderation')}
          />
          <ListRow
            testID="profile-appeals"
            title="Appeals"
            accessibilityLabel="Open appeals queue"
            onPress={() => router.push('/(tabs)/moderation-appeals')}
          />
          <ListRow
            testID="profile-moderation-log"
            title="Action log"
            accessibilityLabel="Open moderation action log"
            onPress={() => router.push('/(tabs)/moderation-log')}
          />
        </>
      ) : null}

      <ListRow
        testID="profile-edit"
        title="Edit Profile"
        leading={<Icon name="settings" size={20} color={COLORS.primary} />}
        onPress={handleEditToggle}
      />

      <ListRow
        testID="profile-export"
        title="Export my data"
        subtitle="JSON copy and a receipts CSV"
        accessibilityLabel="Export my data"
        onPress={handleExport}
        disabled={isExporting}
        showChevron={false}
        trailing={isExporting ? <ActivityIndicator color={COLORS.primary} /> : undefined}
      />
      {exportStatus === 'progress' ? (
        <Text
          testID="profile-export-progress"
          style={styles.exportStatus}
          accessibilityLiveRegion="polite"
        >
          Preparing your export…
        </Text>
      ) : null}
      {exportStatus === 'success' ? (
        <Text
          testID="profile-export-success"
          style={styles.exportStatus}
          accessibilityLiveRegion="polite"
        >
          Export ready
        </Text>
      ) : null}
      {exportStatus === 'error' && exportError ? (
        <Text
          testID="profile-export-error"
          style={styles.exportError}
          accessibilityLiveRegion="polite"
        >
          {exportError}
        </Text>
      ) : null}

      <ListRow
        testID="profile-privacy"
        title="Privacy policy"
        onPress={() => router.push('/(tabs)/privacy')}
      />

      <ListRow
        testID="profile-terms"
        title="Terms of use"
        onPress={() => router.push('/(tabs)/terms')}
      />

      <ListRow
        testID="profile-about"
        title="About"
        onPress={() => router.push('/(tabs)/about')}
      />

      <ListRow
        testID="profile-licenses"
        title="Open-source licenses"
        onPress={() => router.push('/(tabs)/licenses')}
      />

      <ListRow
        testID="profile-delete"
        title="Delete Account"
        tone="danger"
        showChevron={false}
        onPress={handleDeleteAccount}
      />

      <ListRow
        testID="profile-signout"
        title="Sign Out"
        tone="danger"
        showChevron={false}
        leading={<Icon name="logout" size={20} color={COLORS.danger} />}
        onPress={handleSignOut}
      />
      </View>
    </View>
  );

  // Only show badges in FlatList data when loaded and no error
  const badgeData = !isLoading && !error ? badges : [];

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={badgeData}
        renderItem={renderBadgeItem}
        keyExtractor={badgeKeyExtractor}
        numColumns={3}
        ListHeaderComponent={renderHeader}
        ListFooterComponent={renderFooter}
        contentContainerStyle={styles.content}
        columnWrapperStyle={badgeData.length > 0 ? styles.badgesRow : undefined}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.lg,
  },
  header: {
    alignItems: 'center',
    marginBottom: THEME.spacing.xl,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: THEME.spacing.md,
  },
  avatarText: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: 'bold',
    color: COLORS.dark,
  },
  username: {
    fontSize: THEME.fonts.xxl,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  email: {
    fontSize: THEME.fonts.base,
    color: COLORS.gray400,
    marginTop: THEME.spacing.xs,
  },
  cityText: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray500,
    marginTop: THEME.spacing.xs,
  },
  editForm: {
    width: '100%',
    gap: THEME.spacing.sm,
  },
  editInput: {
    backgroundColor: COLORS.gray800,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  countryButtonText: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  countryPicker: {
    gap: THEME.spacing.sm,
  },
  countryClear: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
  },
  countryList: {
    maxHeight: 160,
  },
  countryRow: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    marginBottom: THEME.spacing.xs,
  },
  countryRowText: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  dietRow: {
    gap: THEME.spacing.xs,
    marginBottom: THEME.spacing.sm,
  },
  dietButton: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.gray800,
  },
  dietButtonOn: {
    backgroundColor: COLORS.primary,
  },
  dietText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  dietTextOn: {
    color: COLORS.dark,
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
  },
  editSaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    gap: THEME.spacing.xs,
  },
  editSaveText: {
    color: COLORS.dark,
    fontWeight: '600',
    fontSize: THEME.fonts.sm,
  },
  editCancelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.gray700,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    gap: THEME.spacing.xs,
  },
  editCancelText: {
    color: COLORS.gray400,
    fontWeight: '600',
    fontSize: THEME.fonts.sm,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.xl,
  },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.gray800,
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: THEME.fonts.xxl,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  statName: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
    marginTop: THEME.spacing.xs,
  },
  weekBlock: {
    marginBottom: THEME.spacing.lg,
  },
  weekStats: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  weekBest: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  insightsRow: {
    marginTop: THEME.spacing.md,
    gap: THEME.spacing.md,
  },
  weekSpinner: {
    marginBottom: THEME.spacing.lg,
  },
  sectionTitle: {
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    color: COLORS.white,
    marginTop: THEME.spacing.lg,
    marginBottom: THEME.spacing.md,
  },
  badgesRow: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  badgeItem: {
    flex: 1,
    maxWidth: '33%',
    backgroundColor: COLORS.gray800,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
  },
  badgeItemLocked: {
    opacity: 0.5,
  },
  badgeIcon: {
    width: 50,
    height: 50,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: THEME.spacing.sm,
  },
  badgeIconLocked: {
    backgroundColor: COLORS.gray700,
  },
  badgeEmoji: {
    fontSize: THEME.fonts.xxl,
  },
  badgeName: {
    fontSize: THEME.fonts.xs,
    color: COLORS.white,
    textAlign: 'center',
  },
  locked: {
    fontSize: THEME.fonts.xs,
    color: COLORS.gray400,
    marginTop: THEME.spacing.xs,
  },
  errorState: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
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
    borderColor: COLORS.primary,
  },
  retryText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  footerSection: {
    marginTop: THEME.spacing.xl,
  },
  mealError: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginBottom: THEME.spacing.md,
  },
  exportStatus: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.sm,
  },
  exportError: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.sm,
  },
  settingsList: {
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
});
