import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { GlassSurface } from '@/components/GlassSurface';
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchIsModerator,
  saveCityEditorPick,
  type EditorPick,
} from '@/lib/api';
import { EDITOR_PICK_NOTE_MAX } from '@/lib/coldStart';
import { showAlert } from '@/lib/alert';
import { CITY_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import { COLORS, THEME } from '@/constants/colors';

export default function EditorPicksScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [allowed, setAllowed] = useState(false);
  const [city, setCity] = useState(user?.city?.trim() ?? '');
  const [restaurant, setRestaurant] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<EditorPick[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const cityRef = useRef(city);
  const requestRef = useRef(0);
  const listRef = useRef<FlatList<EditorPick>>(null);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    const target = cityRef.current.trim();
    setError(null);
    try {
      const moderator = await fetchIsModerator();
      if (request !== requestRef.current) return;
      setAllowed(moderator);
      if (!moderator) {
        setRows([]);
        setError('Moderator access required');
        return;
      }
      if (!target) {
        setRows([]);
        return;
      }
      const next = await fetchCityEditorPicks(target);
      if (request === requestRef.current) setRows(next);
    } catch {
      if (request === requestRef.current) setError('Could not load editor picks');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        requestRef.current += 1;
      };
    }, [load]),
  );

  const handleCityChange = (value: string) => {
    cityRef.current = value;
    requestRef.current += 1;
    setCity(value);
    setRows([]);
    setError(null);
  };

  const save = async () => {
    if (isSaving) return;
    if (!city.trim() || !restaurant.trim() || !note.trim()) {
      showAlert('Missing details', 'Enter a city, a restaurant name, and a short note.');
      return;
    }
    setIsSaving(true);
    try {
      await saveCityEditorPick(city, restaurant, note);
      setRestaurant('');
      setNote('');
      await load();
    } catch {
      showAlert('Error', 'Could not save that editor pick');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = (item: EditorPick) => {
    showAlert('Delete editor pick?', 'Remove ' + item.restaurantName + ' from ' + item.city + '?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteCityEditorPick(item.id)
            .then(() => load())
            .catch(() => showAlert('Error', 'Could not delete that pick'));
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title={"Editor's picks"} onBack={() => router.back()} backTestID="editor-picks-back" />
      </View>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      {error && !allowed ? (
        <EmptyState
          testID="editor-picks-denied"
          icon={<Icon name="shield" size={32} color={COLORS.gray300} />}
          title={"Editor's picks"}
          body={error}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={rows}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            allowed ? (
              <View style={styles.form}>
                <Text style={styles.note}>
                  Moderator notes for a city that does not have crowd scores yet. No scores are stored here.
                  Saving the same restaurant again updates its note.
                </Text>
                <TextInput
                  testID="editor-picks-city"
                  value={city}
                  onChangeText={handleCityChange}
                  onSubmitEditing={() => void load()}
                  placeholder="City"
                  placeholderTextColor={COLORS.gray500}
                  style={styles.input}
                  maxLength={CITY_MAX}
                  accessibilityLabel="City"
                />
                <TextInput
                  testID="editor-picks-restaurant"
                  value={restaurant}
                  onChangeText={setRestaurant}
                  placeholder="Restaurant name"
                  placeholderTextColor={COLORS.gray500}
                  style={styles.input}
                  maxLength={RESTAURANT_NAME_MAX}
                  accessibilityLabel="Restaurant name"
                />
                <TextInput
                  testID="editor-picks-note"
                  value={note}
                  onChangeText={setNote}
                  placeholder="Short note"
                  placeholderTextColor={COLORS.gray500}
                  style={styles.input}
                  maxLength={EDITOR_PICK_NOTE_MAX}
                  accessibilityLabel="Short note"
                />
                <Button
                  testID="editor-picks-save"
                  title="Save pick"
                  loading={isSaving}
                  disabled={isSaving}
                  onPress={() => void save()}
                />
                <Button testID="editor-picks-load" title="Load city" variant="secondary" onPress={() => void load()} />
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <GlassSurface testID={'editor-picks-row-' + item.id} style={styles.row}>
              <Text style={styles.pickLabel}>{"Editor's pick"}</Text>
              <Text style={styles.pickName}>{item.restaurantName}</Text>
              <Text style={styles.note}>{item.note}</Text>
              <Button
                testID={'editor-picks-edit-' + item.id}
                title="Edit note"
                variant="secondary"
                accessibilityLabel={'Edit note for ' + item.restaurantName}
                onPress={() => {
                  setRestaurant(item.restaurantName);
                  setNote(item.note);
                  listRef.current?.scrollToOffset({ offset: 0, animated: false });
                }}
              />
              <Button
                testID={'editor-picks-delete-' + item.id}
                title="Delete pick"
                variant="danger"
                accessibilityLabel={'Delete editor pick for ' + item.restaurantName}
                onPress={() => confirmDelete(item)}
              />
            </GlassSurface>
          )}
          ListEmptyComponent={
            error ? (
              <View style={styles.row}>
                <Text testID="editor-picks-error" style={styles.note}>{error}</Text>
                <Button testID="editor-picks-retry" title="Retry" variant="secondary" onPress={() => void load()} />
              </View>
            ) : (
              <Text testID="editor-picks-empty" style={styles.note}>
                {city.trim() ? 'No editor picks loaded for this city.' : 'Enter a city to manage its editor picks.'}
              </Text>
            )
          }
        />
      )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  top: {
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.sm,
  },
  flex: { flex: 1 },
  note: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
  list: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  form: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  row: {
    gap: THEME.spacing.sm,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  pickLabel: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  pickName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  input: {
    minHeight: THEME.minTouch,
    backgroundColor: COLORS.surface,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingHorizontal: THEME.spacing.md,
  },
});
