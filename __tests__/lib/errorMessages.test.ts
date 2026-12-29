import { isNetworkError, toUserMessage } from '@/lib/errorMessages';

describe('toUserMessage', () => {
  it('maps network failures to an offline sentence', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(toUserMessage(new TypeError('Failed to fetch'))).toBe(
      'You appear to be offline. Check your connection and try again.',
    );
    expect(toUserMessage(new Error('Network request failed'))).toBe(
      'You appear to be offline. Check your connection and try again.',
    );
  });

  it('maps timeouts, rate limits, auth, permission, missing rows, and 5xx', () => {
    expect(toUserMessage({ message: 'timeout', status: 408 })).toBe(
      'The request timed out. Try again.',
    );
    expect(toUserMessage({ message: 'slow', status: 429 })).toBe(
      'Too many requests. Try again later.',
    );
    expect(toUserMessage({ message: 'Too many writes. Try again later.' })).toBe(
      'Too many requests. Try again later.',
    );
    expect(toUserMessage({ message: 'jwt expired', status: 401 })).toBe('Please sign in again.');
    expect(toUserMessage({ message: 'denied', status: 403 })).toBe(
      'You do not have permission to do that.',
    );
    expect(toUserMessage({ message: 'missing', code: 'PGRST116' })).toBe(
      'That item could not be found.',
    );
    expect(toUserMessage({ message: 'boom', status: 500 })).toBe(
      'The server could not complete that request. Try again.',
    );
  });

  it('keeps an existing Failed to prefix and falls back for unknown errors', () => {
    expect(toUserMessage(new Error('Failed to load receipts'))).toBe('Failed to load receipts');
    expect(toUserMessage({ weird: true }, 'Please try again.')).toBe('Please try again.');
  });
});
