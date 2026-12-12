import { SUGGESTED_ITEM_TAGS } from '@/constants/itemTags';
import { isValidTag, mergeItemTags, normalizeTag } from '@/lib/tags';

describe('item tags', () => {
  it('normalizes and rejects empty or long tags', () => {
    expect(normalizeTag('  Large   Portion ')).toBe('large portion');
    expect(isValidTag('spicy')).toBe(true);
    expect(isValidTag('   ')).toBe(false);
    expect(isValidTag('x'.repeat(25))).toBe(false);
  });

  it('prefers the crowd tally and keeps the local tag the diner can vote on', () => {
    const chips = mergeItemTags({
      localTags: [{ id: 'tag-1', tag: 'Spicy', up_votes: 1, down_votes: 0 }],
      tallies: [{ tag: 'spicy', up_votes: 8, down_votes: 2 }],
      myVotes: [{ tag_id: 'tag-1', vote: 1 }],
      suggestions: SUGGESTED_ITEM_TAGS,
    });

    const spicy = chips.find((chip) => chip.tag === 'spicy');
    expect(spicy).toMatchObject({
      upVotes: 8,
      downVotes: 2,
      localTagId: 'tag-1',
      myVote: 1,
    });
    expect(chips[0].tag).toBe('spicy');
    expect(chips.find((chip) => chip.tag === 'fresh')?.upVotes).toBe(0);
  });

  it('uses the local count when the crowd has not tallied the tag yet', () => {
    const chips = mergeItemTags({
      localTags: [{ id: 'tag-2', tag: 'crispy', up_votes: 1, down_votes: 0 }],
      tallies: [],
      myVotes: [],
      suggestions: [],
    });

    expect(chips).toEqual([
      {
        tag: 'crispy',
        upVotes: 1,
        downVotes: 0,
        localTagId: 'tag-2',
        myVote: 0,
      },
    ]);
  });
});
