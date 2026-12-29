import { itemMatchesExpected, unexpectedScanItems } from '@/lib/scanLogic/evalReceiptMatch';

const taquito = {
  name: 'Bacon & Chz Taquito',
  nameIncludes: ['taquito'],
  nameRequiresAll: ['bacon'],
  nameRejects: ['chicken or beef'],
};

describe('eval receipt matching', () => {
  it('accepts the printed taquito name and rejects a generic chicken-or-beef line', () => {
    expect(itemMatchesExpected('BACON & CHZ TAQUITO', taquito)).toBe(true);
    expect(itemMatchesExpected('CHICKEN OR BEEF TAQUITO', taquito)).toBe(false);
  });

  it('flags items that match none of the expected dishes', () => {
    expect(
      unexpectedScanItems(
        ['BACON & CHZ TAQUITO', 'SM COKE, EASY ICE', 'PICANTE PC', 'WHALEN #4'],
        [
          taquito,
          { name: 'Sm Coke', nameIncludes: ['coke', 'cola'] },
          { name: 'Picante PC', nameIncludes: ['picante'] },
        ],
      ),
    ).toEqual(['WHALEN #4']);
  });
});
