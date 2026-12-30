import { isDroppedScanItemName, validateVisionReceipt } from '@/lib/scanLogic/scanSchema';

describe('payment line filter', () => {
  it.each(['Cash', 'Cash 50.00', 'Cash $20.00', 'Cash: 20.00', 'Cash EUR', 'Cash (USD)', 'Change', 'Change due', 'Change 0.25', 'BAR', 'Bar 12,50', 'Tender 10.00', 'Tendered', 'Cash back'])(
    'drops payment line %s',
    (name) => {
      expect(isDroppedScanItemName(name)).toBe(true);
    },
  );

  it.each(['Tender Chicken', 'Tender Strips', 'Bar Nuts', 'Bar-B-Q Chicken', 'Bar Pizza', 'Protein Bar', 'Grosswald Glas 0,1', '5 PICANTE PC'])(
    'keeps food item %s',
    (name) => {
      expect(isDroppedScanItemName(name)).toBe(false);
      const parsed = validateVisionReceipt({
        restaurantName: 'Cafe',
        items: [{ name: 'Coke', quantity: 1, price: 2 }, { name, quantity: 1, price: 6 }],
        subtotal: 8,
        total: 8,
      });
      expect(parsed.ok && parsed.receipt.items.map((item) => item.name)).toEqual(['Coke', name]);
    },
  );
});
