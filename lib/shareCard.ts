import { asNumber } from '@/lib/utils';

export const SHARE_CARD_MEAL_LIMIT = 3;

export interface ShareMeal {
  id: string;
  restaurantName: string;
  score: number;
}

interface ShareMealSource {
  id: string;
  restaurant_name: string;
  total: number | string | null;
  calories_per_dollar: number | string | null;
}

/** Highest calories-per-dollar meals. Drafts and zero scores are left off the card. */
export function bestMeals(receipts: ShareMealSource[], limit = SHARE_CARD_MEAL_LIMIT): ShareMeal[] {
  return receipts
    .map((receipt) => ({
      id: receipt.id,
      restaurantName: receipt.restaurant_name,
      score: asNumber(receipt.calories_per_dollar),
      total: asNumber(receipt.total),
    }))
    .filter((meal) => meal.total > 0 && meal.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map((meal) => ({
      id: meal.id,
      restaurantName: meal.restaurantName,
      score: meal.score,
    }));
}
