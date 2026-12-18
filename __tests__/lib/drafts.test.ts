import {
  DRAFT_RESTAURANT_NAME,
  draftAmountInput,
  draftRestaurantInput,
  isUnfinishedDraft,
} from '@/lib/drafts';

describe('isUnfinishedDraft', () => {
  it('treats a zero or missing total as unfinished', () => {
    expect(isUnfinishedDraft({ total: 0 })).toBe(true);
    expect(isUnfinishedDraft({ total: '0' })).toBe(true);
    expect(isUnfinishedDraft({ total: '0.00' })).toBe(true);
    expect(isUnfinishedDraft({ total: null })).toBe(true);
    expect(isUnfinishedDraft({})).toBe(true);
  });

  it('treats a positive total as saved, including numeric strings', () => {
    expect(isUnfinishedDraft({ total: 8 })).toBe(false);
    expect(isUnfinishedDraft({ total: '8.50' })).toBe(false);
    expect(isUnfinishedDraft({ total: 0.01 })).toBe(false);
  });

  it('does not treat a negative total as saved', () => {
    expect(isUnfinishedDraft({ total: -1 })).toBe(true);
  });
});

describe('draft form values', () => {
  it('clears the placeholder restaurant name', () => {
    expect(draftRestaurantInput(DRAFT_RESTAURANT_NAME)).toBe('');
    expect(draftRestaurantInput('  New Receipt  ')).toBe('');
    expect(draftRestaurantInput('')).toBe('');
    expect(draftRestaurantInput(null)).toBe('');
    expect(draftRestaurantInput('Gallery Grill')).toBe('Gallery Grill');
  });

  it('leaves zero amounts blank and keeps a positive amount', () => {
    expect(draftAmountInput(0)).toBe('');
    expect(draftAmountInput('0.00')).toBe('');
    expect(draftAmountInput(null)).toBe('');
    expect(draftAmountInput('8.5')).toBe('8.5');
  });
});
