import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'r1' }),
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 80, city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
  saveReceipt: jest.fn(),
  fetchReceipt: jest.fn(),
  fetchLineItems: jest.fn(),
  fetchItemMedian: jest.fn(),
  getNutritionData: jest.fn(),
  createPost: jest.fn(),
  fetchItemTagContext: jest.fn(),
  createItemTag: jest.fn(),
  setItemTagVote: jest.fn(),
}));

jest.mock('@/lib/services/receipt', () => ({
  addLineItems: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import { createItemTag, fetchItemTagContext, fetchLineItems, fetchReceipt, setItemTagVote } from '@/lib/api';

describe('ResultsScreen item tags', () => {
  beforeEach(() => {
    (fetchReceipt as jest.Mock).mockResolvedValue({
      id: 'r1',
      restaurant_name: 'Taco Bell',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    });
    (fetchLineItems as jest.Mock).mockResolvedValue([
      { id: 'li-1', receipt_id: 'r1', item_name: 'Taco', price: 3, quantity: 1 },
    ]);
    (fetchItemTagContext as jest.Mock).mockResolvedValue({ tags: [], tallies: [], votes: [] });
    (createItemTag as jest.Mock).mockResolvedValue({
      id: 'tag-1',
      line_item_id: 'li-1',
      tag: 'spicy',
      up_votes: 0,
      down_votes: 0,
    });
    (setItemTagVote as jest.Mock).mockResolvedValue(undefined);
  });

  it('creates a tag and upvotes it from a suggestion', async () => {
    const screen = render(<ResultsScreen />);

    expect(await screen.findByTestId('tag-up-li-1-spicy')).toBeTruthy();
    await waitFor(() => {
      expect(fetchItemTagContext).toHaveBeenCalledWith(
        'Taco Bell',
        [{ id: 'li-1', itemName: 'Taco' }],
        'u1'
      );
    });

    fireEvent.press(screen.getByTestId('tag-up-li-1-spicy'));

    await waitFor(() => {
      expect(createItemTag).toHaveBeenCalledWith('li-1', 'spicy');
      expect(setItemTagVote).toHaveBeenCalledWith('tag-1', 'u1', 1);
    });
  });
});
