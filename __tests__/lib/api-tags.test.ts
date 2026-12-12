import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createItemTag, fetchItemTagContext, setItemTagVote } from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

const tag = {
  id: 'tag-1',
  line_item_id: 'li-1',
  tag: 'spicy',
  up_votes: 0,
  down_votes: 0,
  created_at: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  resetSupabaseMocks();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('item tag queries', () => {
  it('returns an empty context without querying when there are no line items', async () => {
    const result = await fetchItemTagContext('Taco Bell', []);
    expect(result).toEqual({ tags: [], tallies: [], votes: [] });
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('loads tags, tallies, and the caller votes', async () => {
    const tags = createQueryBuilder();
    tags._setResponse({ data: [tag], error: null });
    const tallies = createQueryBuilder();
    tallies._setResponse({
      data: [{ id: 't1', item_name: 'taco', restaurant_name: 'taco bell', tag: 'spicy', up_votes: 4, down_votes: 1 }],
      error: null,
    });
    const votes = createQueryBuilder();
    votes._setResponse({
      data: [{ id: 'v1', tag_id: 'tag-1', user_id: 'user-1', vote: 1 }],
      error: null,
    });
    const builders = [tags, tallies, votes];
    mockSupabase.from.mockImplementation(() => builders.shift() ?? createQueryBuilder());

    const result = await fetchItemTagContext(
      ' Taco   Bell ',
      [{ id: 'li-1', itemName: 'Taco' }],
      'user-1'
    );

    expect(tags.in).toHaveBeenCalledWith('line_item_id', ['li-1']);
    expect(tallies.eq).toHaveBeenCalledWith('restaurant_name', 'taco bell');
    expect(tallies.in).toHaveBeenCalledWith('item_name', ['taco']);
    expect(result.tags).toEqual([tag]);
    expect(result.tallies).toHaveLength(1);
    expect(result.votes[0].vote).toBe(1);
  });

  it('returns the existing tag when the insert conflicts', async () => {
    const insert = createQueryBuilder();
    insert._setResponse({ data: null, error: { message: 'duplicate' } });
    const existing = createQueryBuilder();
    existing._setResponse({ data: tag, error: null });
    const builders = [insert, existing];
    mockSupabase.from.mockImplementation(() => builders.shift() ?? createQueryBuilder());

    const result = await createItemTag('li-1', ' Spicy ');
    expect(result.id).toBe('tag-1');
    expect(insert.insert).toHaveBeenCalledWith(
      expect.objectContaining({ line_item_id: 'li-1', tag: 'spicy', up_votes: 0, down_votes: 0 })
    );
  });

  it('rejects a blank tag', async () => {
    await expect(createItemTag('li-1', '   ')).rejects.toThrow('1 to 24 characters');
  });

  it('upserts an up vote and deletes a cleared vote', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: null, error: null });
    mockSupabase.from.mockReturnValue(builder);

    await setItemTagVote('tag-1', 'user-1', 1);
    expect(builder.upsert).toHaveBeenCalledWith(
      { tag_id: 'tag-1', user_id: 'user-1', vote: 1 },
      { onConflict: 'tag_id,user_id' }
    );

    await setItemTagVote('tag-1', 'user-1', 0);
    expect(builder.delete).toHaveBeenCalled();
    expect(builder.eq).toHaveBeenCalledWith('tag_id', 'tag-1');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });
});
