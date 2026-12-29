import { compareHistory, historySort, sortHistoryReceipts } from '@/lib/historySort';

const older = {
  id: 'older',
  total: 13,
  calories_per_dollar: 30,
  created_at: '2026-12-10T00:00:00.000Z',
};
const newer = {
  id: 'newer',
  total: 8,
  calories_per_dollar: 180,
  created_at: '2026-12-17T00:00:00.000Z',
};
const tie = {
  id: 'tie',
  total: 8,
  calories_per_dollar: 180,
  created_at: '2026-12-16T00:00:00.000Z',
};

describe('history sort', () => {
  it('keeps unknown sorts on newest', () => {
    expect(historySort(undefined)).toBe('newest');
    expect(historySort('nope')).toBe('newest');
    expect(historySort('spend')).toBe('spend');
  });

  it('puts the better deal first and breaks a tie with the newer scan', () => {
    expect(sortHistoryReceipts([older, tie, newer], 'score').map((row) => row.id)).toEqual([
      'newer',
      'tie',
      'older',
    ]);
    expect(compareHistory('score', newer, tie)).toBeLessThan(0);
  });

  it('puts the larger total first', () => {
    expect(sortHistoryReceipts([newer, older], 'spend').map((row) => row.id)).toEqual([
      'older',
      'newer',
    ]);
  });

  it('puts a null score after every numeric score', () => {
    const unscored = {
      id: 'null-score',
      total: 0,
      calories_per_dollar: null,
      created_at: '2026-12-18T00:00:00.000Z',
    };
    expect(sortHistoryReceipts([unscored, older, newer], 'score').map((row) => row.id)).toEqual([
      'newer',
      'older',
      'null-score',
    ]);
  });
});
