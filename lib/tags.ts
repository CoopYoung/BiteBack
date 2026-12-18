export const ITEM_TAG_MAX = 24;

export type TagVoteValue = -1 | 0 | 1;

export interface TagChip {
  tag: string;
  upVotes: number;
  downVotes: number;
  localTagId: string | null;
  myVote: TagVoteValue;
}

export function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isValidTag(tag: string): boolean {
  const normalized = normalizeTag(tag);
  return normalized.length > 0 && normalized.length <= ITEM_TAG_MAX;
}

export function asTagVote(value: number): TagVoteValue {
  if (value === 1 || value === -1) return value;
  return 0;
}

/**
 * Community tallies win when they exist. A diner's vote is one row per dish
 * and tag, matched by the tag text, not by a line-item tag id.
 */
export function mergeItemTags(input: {
  localTags: Array<{ id: string; tag: string; up_votes: number; down_votes: number }>;
  tallies: Array<{ tag: string; up_votes: number; down_votes: number }>;
  myVotes: Array<{ tag: string; vote: number }>;
  suggestions: readonly string[];
}): TagChip[] {
  const chips = new Map<string, TagChip>();

  const ensure = (tag: string): TagChip => {
    const key = normalizeTag(tag);
    const existing = chips.get(key);
    if (existing) return existing;
    const created: TagChip = {
      tag: key,
      upVotes: 0,
      downVotes: 0,
      localTagId: null,
      myVote: 0,
    };
    chips.set(key, created);
    return created;
  };

  for (const suggestion of input.suggestions) {
    ensure(suggestion);
  }

  for (const tally of input.tallies) {
    const chip = ensure(tally.tag);
    chip.upVotes = tally.up_votes;
    chip.downVotes = tally.down_votes;
  }

  for (const vote of input.myVotes) {
    ensure(vote.tag);
  }

  const voteByTag = new Map(
    input.myVotes.map((vote) => [normalizeTag(vote.tag), asTagVote(vote.vote)])
  );

  for (const [key, chip] of chips) {
    chip.myVote = voteByTag.get(key) ?? 0;
  }

  for (const tag of input.localTags) {
    const chip = ensure(tag.tag);
    chip.localTagId = tag.id;
    chip.myVote = voteByTag.get(chip.tag) ?? 0;
    const hasTally = input.tallies.some((tally) => normalizeTag(tally.tag) === chip.tag);
    if (!hasTally) {
      chip.upVotes = tag.up_votes;
      chip.downVotes = tag.down_votes;
    }
  }

  return [...chips.values()].sort((left, right) => {
    const score = right.upVotes - right.downVotes - (left.upVotes - left.downVotes);
    if (score !== 0) return score;
    return left.tag.localeCompare(right.tag);
  });
}
