import {
  bitterReceiptWeight,
  isNewScoreAccount,
  isReceiptBacked,
} from '@/lib/bitterWeights';

describe('bitterWeights', () => {
  it('treats only a server-backed scored receipt as backed', () => {
    expect(isReceiptBacked({ scoreBacked: true, total: 10 })).toBe(true);
    expect(isReceiptBacked({ scoreBacked: true, total: 0 })).toBe(false);
    expect(isReceiptBacked({ scoreBacked: false, total: 10 })).toBe(false);
    expect(isReceiptBacked({ total: 10 })).toBe(false);
  });

  it('reduces weight for unbacked receipts and very new accounts', () => {
    const established = {
      createdAt: '2026-11-01T00:00:00.000Z',
      scoredReceiptCount: 4,
      nowMs: Date.parse('2026-12-29T00:00:00.000Z'),
    };
    expect(
      bitterReceiptWeight({ scoreBacked: true, total: 12 }, established),
    ).toBe(1);
    expect(bitterReceiptWeight({ total: 12 }, established)).toBe(0.5);

    const fresh = {
      createdAt: '2026-12-28T12:00:00.000Z',
      scoredReceiptCount: 4,
      nowMs: Date.parse('2026-12-29T00:00:00.000Z'),
    };
    expect(isNewScoreAccount(fresh)).toBe(true);
    expect(bitterReceiptWeight({ scoreBacked: true, total: 12 }, fresh)).toBe(0.4);
    expect(bitterReceiptWeight({ total: 12 }, fresh)).toBe(0.2);
  });
});
