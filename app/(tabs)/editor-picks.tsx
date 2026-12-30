import { useCallback, useState } from 'react';
import {
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchIsModerator,
  saveCityEditorPick,
  type EditorPick,
} from '@/lib/api';
import { EDITOR_PICK_NOTE_MAX } from '@/lib/coldStart';
import { showAlert } from '@/lib/alert';
import { COLORS, THEME } from '@/constants/colors';

export default function EditorPicksScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [city, setCity] = useState('');
  const [restaurant, setRestaurant] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<EditorPick[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const moderator = await fetchIsModerator();
      setAllowed(moderator);
      if (!moderator) {
        setRows([]);
        setError('Moderator access required');
        return;
      }
      if (!city.trim()) {
        setRows([]);
        return;
      }
      setRows(await fetchCityEditorPicks(city));
    } catch {
      setError('Could not load editor picks');
    }
  }, [city]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const save = () => {
    void (async () => {
      try {
        await saveCityEditorPick(city, restaurant, note);
        setRestaurant('');
        setNote('');
        await load();
      } catch {
        showAlert('Error', 'Could not save that editor pick');
      }
    })();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title={"Editor's picks"} onBack={() => router.back()} backTestID="editor-picks-back" />
      </View>
      <Text style={styles.note}>
        Moderator notes for a city that does not have crowd scores yet. No scores are stored here.
      </Text>
      {error ? (
        <EmptyState
          testID="editor-picks-denied"
          icon={<Icon name="shield" size={32} color={COLORS.gray300} />}
          title={"Editor's picks"}
          body={error}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            allowed ? (
              <View style={styles.form}>
                <TextInput
                  testID="editor-picks-city"
                  value={city}
                  onChangeText={setCity}
                  placeholder="City"
                  placeholderTextColor={COLORS.gray500}
                  style={styles.input}
                  accessibilityLabel="City"
                />
                <TextInput
                  testID="editor-picks-restaurant"
                  value={restaurant}
                  onChangeText={setRestaurant}
                  placeholder="Restaurant name"
                  placeholderTextColor={COLORS.gray500}
                  style={styles.input}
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
                <Button testID="editor-picks-save" title="Save pick" onPress={save} />
                <Button testID="editor-picks-load" title="Load city" variant="secondary" onPress={() => void load()} />
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <ListRow
              testID={`editor-picks-row-${item.id}`}
              title={item.restaurantName}
              subtitle={`Editor pick · ${item.note}`}
              onPress={() => {
                void deleteCityEditorPick(item.id)
                  .then(() => load())
                  .catch(() => showAlert('Error', 'Could not delete that pick'));
              }}
            />
          )}
          ListEmptyComponent={
            <Text testID="editor-picks-empty" style={styles.note}>
              No editor picks for this city yet.
            </Text>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  top: {
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.sm,
  },
  note: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
    paddingHorizontal: THEME.pagePadding,
    marginBottom: THEME.spacing.sm,
  },
  list: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  form: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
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
