import { normalizeReceiptSearch } from '@/lib/receiptSearch';

describe('normalizeReceiptSearch', () => {
  it('trims and drops wildcard characters', () => {
    expect(normalizeReceiptSearch('  Ta%co_ Bell\\ ')).toBe('Taco Bell');
  });

  it('returns an empty string for a blank query', () => {
    expect(normalizeReceiptSearch(undefined)).toBe('');
    expect(normalizeReceiptSearch('   %_')).toBe('');
  });

  it('keeps at most 80 characters', () => {
    expect(normalizeReceiptSearch('a'.repeat(90))).toHaveLength(80);
  });
});
