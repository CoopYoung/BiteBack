import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import { ITEM_TAG_MAX, type TagChip } from '@/lib/tags';

export interface ItemTagGroup {
  lineItemId: string;
  itemName: string;
  chips: TagChip[];
}

interface ItemTagsProps {
  groups: ItemTagGroup[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onVote: (itemName: string, chip: TagChip, vote: 1 | -1) => void;
  onAdd: (itemName: string, lineItemId: string, tag: string) => void;
}

export function ItemTags({ groups, isLoading, error, onRetry, onVote, onAdd }: ItemTagsProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const renderChip = (itemName: string, lineItemId: string, chip: TagChip) => (
    <View style={styles.chip} testID={`tag-chip-${lineItemId}-${chip.tag}`}>
      <Text style={styles.chipLabel}>{chip.tag}</Text>
      <Text style={styles.chipCount}>
        {chip.upVotes} up, {chip.downVotes} down
      </Text>
      <View style={styles.voteRow}>
        <TouchableOpacity
          testID={`tag-up-${lineItemId}-${chip.tag}`}
          onPress={() => onVote(itemName, chip, 1)}
          style={styles.voteButton}
        >
          <Text style={chip.myVote === 1 ? styles.voteUpOn : styles.voteUp}>Up</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`tag-down-${lineItemId}-${chip.tag}`}
          onPress={() => onVote(itemName, chip, -1)}
          style={styles.voteButton}
        >
          <Text style={chip.myVote === -1 ? styles.voteDownOn : styles.voteDown}>Down</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderGroup = ({ item }: { item: ItemTagGroup }) => (
    <View style={styles.group} testID={`tag-group-${item.lineItemId}`}>
      <Text style={styles.itemName}>{item.itemName}</Text>
      <FlatList
        data={item.chips}
        scrollEnabled={false}
        keyExtractor={(chip) => chip.tag}
        renderItem={({ item: chip }) => renderChip(item.itemName, item.lineItemId, chip)}
      />
      <View style={styles.addRow}>
        <TextInput
          testID={`tag-input-${item.lineItemId}`}
          style={styles.input}
          placeholder="Add a tag"
          placeholderTextColor={COLORS.gray400}
          value={drafts[item.lineItemId] ?? ''}
          maxLength={ITEM_TAG_MAX}
          onChangeText={(value) =>
            setDrafts((current) => ({ ...current, [item.lineItemId]: value }))
          }
        />
        <TouchableOpacity
          testID={`tag-add-${item.lineItemId}`}
          style={styles.addButton}
          onPress={() => {
            onAdd(item.itemName, item.lineItemId, drafts[item.lineItemId] ?? '');
            setDrafts((current) => ({ ...current, [item.lineItemId]: '' }));
          }}
        >
          <Text style={styles.addText}>Add</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.card} testID="item-tags">
      <Text style={styles.title}>Item tags</Text>
      {isLoading ? <ActivityIndicator color={COLORS.white} /> : null}
      {error ? (
        <View style={styles.errorBlock}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={onRetry} style={styles.retryButton} testID="tags-retry">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {!isLoading && !error && groups.length === 0 ? (
        <Text style={styles.empty}>Add items to this receipt before tagging them.</Text>
      ) : null}
      {groups.length > 0 ? (
        <FlatList
          data={groups}
          keyExtractor={(item) => item.lineItemId}
          renderItem={renderGroup}
          scrollEnabled={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  errorBlock: {
    gap: THEME.spacing.sm,
  },
  errorText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    alignSelf: 'flex-start',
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
  group: {
    paddingTop: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  itemName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  chip: {
    backgroundColor: COLORS.gray900,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.xs,
  },
  chipLabel: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  chipCount: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.xs,
  },
  voteRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  voteButton: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: THEME.spacing.xs,
  },
  voteUp: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  voteUpOn: {
    color: COLORS.excellent,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  voteDown: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  voteDownOn: {
    color: COLORS.poor,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  addRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.gray900,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  addButton: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  addText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
  },
});
