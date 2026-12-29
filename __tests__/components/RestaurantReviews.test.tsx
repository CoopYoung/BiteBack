import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { RestaurantReviews } from '@/components/RestaurantReviews';
import type { RestaurantReview } from '@/types';

const ada: RestaurantReview = {
  id: 'rev-1',
  user_id: 'user-1',
  restaurant_name: 'Taco Bell',
  restaurant_key: 'taco bell',
  city: 'Austin',
  rating: 5,
  body: 'Huge portions',
  display_name: 'Ada',
  receipt_id: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

const emptySummary = { count: 0, averageRating: null, capped: false };

describe('RestaurantReviews', () => {
  it('posts a new rating and comment', () => {
    const onSubmit = jest.fn();
    const screen = render(
      <RestaurantReviews
        reviews={[]}
        summary={emptySummary}
        mine={null}
        isLoading={false}
        isSaving={false}
        error={null}
        onRetry={() => {}}
        onSubmit={onSubmit}
        onDelete={() => {}}
      />
    );

    expect(screen.getByTestId('reviews-summary').props.children).toBe(
      'No reviews yet. Be the first.'
    );
    fireEvent.press(screen.getByTestId('review-star-4'));
    fireEvent.changeText(screen.getByTestId('review-body'), 'Worth it');
    fireEvent.press(screen.getByTestId('review-submit'));

    expect(onSubmit).toHaveBeenCalledWith(4, 'Worth it');
  });

  it('shows an existing review and can remove it', () => {
    const onDelete = jest.fn();
    const screen = render(
      <RestaurantReviews
        reviews={[ada]}
        summary={{
          count: 1,
          averageRating: 5,
          capped: false,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
        }}
        mine={ada}
        isLoading={false}
        isSaving={false}
        error={null}
        onRetry={() => {}}
        onSubmit={() => {}}
        onDelete={onDelete}
      />
    );

    expect(screen.getByText('Ada, 5 of 5')).toBeTruthy();
    expect(screen.getByText('Huge portions')).toBeTruthy();
    expect(screen.getByTestId('reviews-distribution')).toBeTruthy();
    expect(screen.getByText('5: 1')).toBeTruthy();
    expect(screen.getByText('1: 0')).toBeTruthy();
    expect(screen.getByLabelText('1 star 0')).toBeTruthy();
    expect(screen.getByText('Update review')).toBeTruthy();
    fireEvent.press(screen.getByTestId('review-delete'));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
