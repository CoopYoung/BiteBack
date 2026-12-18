import { asNumber } from '@/lib/utils';

export interface ComparableMeal {
  id: string;
  restaurant_name: string;
  total_calories?: number | string | null;
  total?: number | string | null;
  calories_per_dollar?: number | string | null;
  created_at: string;
}

export interface ComparedMeal {
  id: string;
  name: string;
  score: number;
  calories: number;
  total: number;
  createdAt: string;
}

export interface MealComparison {
  left: ComparedMeal;
  right: ComparedMeal;
  /** The meal with the higher calories per dollar. Null when the scores match. */
  winnerId: string | null;
  difference: number;
}

function comparedMeal(meal: ComparableMeal): ComparedMeal {
  return {
    id: meal.id,
    name: meal.restaurant_name,
    score: asNumber(meal.calories_per_dollar),
    calories: asNumber(meal.total_calories),
    total: asNumber(meal.total),
    createdAt: meal.created_at,
  };
}

/** Higher calories per dollar is the better deal. A matching score is a tie. */
export function compareMeals(left: ComparableMeal, right: ComparableMeal): MealComparison {
  const first = comparedMeal(left);
  const second = comparedMeal(right);
  let winnerId: string | null = null;
  if (first.score > second.score) winnerId = first.id;
  else if (second.score > first.score) winnerId = second.id;
  return {
    left: first,
    right: second,
    winnerId,
    difference: Math.abs(first.score - second.score),
  };
}
