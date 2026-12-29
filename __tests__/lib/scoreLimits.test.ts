import {
  DAILY_RATING_LIMIT_MESSAGE,
  isScoreLimitError,
  scoreLimitMessage,
  WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE,
} from '@/lib/scoreLimits';
import { writeFailureMessage } from '@/lib/writeErrors';

describe('scoreLimits', () => {
  it('maps daily and weekly score caps to diner-facing copy', () => {
    expect(isScoreLimitError(new Error(DAILY_RATING_LIMIT_MESSAGE))).toBe(true);
    expect(scoreLimitMessage(`Failed to save rating: ${DAILY_RATING_LIMIT_MESSAGE}`)).toBe(
      DAILY_RATING_LIMIT_MESSAGE,
    );
    expect(
      writeFailureMessage(
        new Error(WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE),
        'Could not save your rating',
      ),
    ).toBe(WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE);
  });
});
