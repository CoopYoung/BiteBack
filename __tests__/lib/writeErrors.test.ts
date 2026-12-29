import {
  isRateLimitError,
  RATE_LIMIT_MESSAGE,
  writeFailureMessage,
} from '@/lib/writeErrors';

describe('writeFailureMessage', () => {
  it('shows the rate-limit message when the server rejects the write', () => {
    const wrapped = new Error('Failed to update like: Too many writes. Try again later.');
    expect(isRateLimitError(wrapped)).toBe(true);
    expect(writeFailureMessage(wrapped, 'Could not update this like')).toBe(RATE_LIMIT_MESSAGE);
  });

  it('keeps the fallback for other failures', () => {
    expect(writeFailureMessage(new Error('offline'), 'Could not update this like')).toBe(
      'Could not update this like'
    );
    expect(isRateLimitError('nope')).toBe(false);
  });
});
