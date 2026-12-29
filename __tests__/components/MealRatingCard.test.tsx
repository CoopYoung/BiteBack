import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { MealRatingCard } from '@/components/MealRatingCard';
import type { MealRating } from '@/lib/ratings';
import type { LineItem } from '@/types';

const meal: MealRating = {
  id: 'rate-1',
  user_id: 'u1',
  receipt_id: 'r1',
  line_item_id: null,
  restaurant_key: 'taco stand',
  city_key: 'austin',
  item_key: null,
  taste: 5,
  quality: 4,
  portion: 3,
  would_order_again: true,
  note: 'Great',
  created_at: '2026-12-10T00:00:00.000Z',
  updated_at: '2026-12-10T00:00:00.000Z',
};

const fries: LineItem = {
  id: 'li-1',
  receipt_id: 'r1',
  item_name: 'Fries',
  price: 2,
  quantity: 1,
};

describe('MealRatingCard', () => {
  it('saves taste, quality, portion, and a would-order-again vote', () => {
    const onSaveMeal = jest.fn();
    const screen = render(
      <MealRatingCard
        meal={null}
        itemRatings={[]}
        lineItems={[]}
        isLoading={false}
        isSaving={false}
        error={null}
        onRetry={() => {}}
        onSaveMeal={onSaveMeal}
        onSaveItem={() => {}}
      />,
    );

    fireEvent.press(screen.getByTestId('meal-rating-taste-5'));
    fireEvent.press(screen.getByTestId('meal-rating-quality-4'));
    fireEvent.press(screen.getByTestId('meal-rating-portion-3'));
    fireEvent.press(screen.getByTestId('meal-rating-again'));
    fireEvent.changeText(screen.getByTestId('meal-rating-note'), 'Great');
    fireEvent.press(screen.getByTestId('meal-rating-save'));

    expect(onSaveMeal).toHaveBeenCalledWith({
      taste: 5,
      quality: 4,
      portion: 3,
      wouldOrderAgain: true,
      note: 'Great',
    });
  });

  it('shows a saved rating and expands item ratings', () => {
    const onSaveItem = jest.fn();
    const screen = render(
      <MealRatingCard
        meal={meal}
        itemRatings={[]}
        lineItems={[fries]}
        isLoading={false}
        isSaving={false}
        error={null}
        onRetry={() => {}}
        onSaveMeal={() => {}}
        onSaveItem={onSaveItem}
      />,
    );

    expect(screen.getByTestId('meal-rating-saved')).toBeTruthy();
    fireEvent.press(screen.getByTestId('meal-rating-edit'));
    expect(screen.getByTestId('meal-rating-save')).toBeTruthy();
    fireEvent.press(screen.getByTestId('meal-rating-items-toggle'));
    fireEvent.press(screen.getByTestId('meal-rating-item-li-1-taste-4'));
    fireEvent.press(screen.getByTestId('meal-rating-item-li-1-save'));
    expect(onSaveItem).toHaveBeenCalledWith(
      'li-1',
      expect.objectContaining({ taste: 4 }),
    );
  });
  it('keeps an unsaved meal edit when an item save refetches the same rating', () => {
    const props = {
      meal,
      itemRatings: [] as MealRating[],
      lineItems: [fries],
      isLoading: false,
      isSaving: false,
      error: null,
      onRetry: () => {},
      onSaveMeal: jest.fn(),
      onSaveItem: () => {},
    };
    const screen = render(<MealRatingCard {...props} />);
    fireEvent.press(screen.getByTestId('meal-rating-edit'));
    fireEvent.press(screen.getByTestId('meal-rating-taste-1'));

    screen.rerender(<MealRatingCard {...props} isLoading />);
    screen.rerender(<MealRatingCard {...props} meal={{ ...meal }} />);
    fireEvent.press(screen.getByTestId('meal-rating-save'));
    expect(props.onSaveMeal).toHaveBeenCalledWith(expect.objectContaining({ taste: 1 }));

    screen.rerender(
      <MealRatingCard
        {...props}
        meal={{ ...meal, taste: 1, updated_at: '2026-12-11T00:00:00.000Z' }}
      />,
    );
    expect(screen.getByTestId('meal-rating-saved')).toBeTruthy();
  });

  it('shows a subtle note when a rating limit is hit', () => {
    const screen = render(
      <MealRatingCard
        meal={null}
        itemRatings={[]}
        lineItems={[]}
        isLoading={false}
        isSaving={false}
        error="You've reached today's rating limit. Try again tomorrow."
        onRetry={() => {}}
        onSaveMeal={() => {}}
        onSaveItem={() => {}}
      />,
    );
    expect(screen.getByTestId('meal-rating-limit-note')).toBeTruthy();
    expect(
      screen.getByText("You've reached today's rating limit. Try again tomorrow."),
    ).toBeTruthy();
    expect(screen.queryByTestId('meal-rating-retry')).toBeNull();
  });
});
