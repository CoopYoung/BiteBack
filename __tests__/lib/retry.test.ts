import { isRetryableError, retryDelayMs, retryRead, RETRY_BASE_MS } from '@/lib/retry';

describe('isRetryableError', () => {
  it('retries network failures, timeouts, 408, 429, and 5xx', () => {
    expect(isRetryableError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryableError(new Error('Network request failed'))).toBe(true);
    expect(isRetryableError({ message: 'timeout', status: 408 })).toBe(true);
    expect(isRetryableError({ message: 'slow down', status: 429 })).toBe(true);
    expect(isRetryableError({ message: 'boom', status: 503 })).toBe(true);
  });

  it('does not retry other 4xx responses', () => {
    expect(isRetryableError({ message: 'nope', status: 400 })).toBe(false);
    expect(isRetryableError({ message: 'denied', status: 401 })).toBe(false);
    expect(isRetryableError({ message: 'forbidden', status: 403 })).toBe(false);
    expect(isRetryableError({ message: 'missing', status: 404 })).toBe(false);
    expect(isRetryableError({ message: 'conflict', status: 409 })).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('uses exponential backoff from a 300ms base plus jitter', () => {
    expect(retryDelayMs(0, RETRY_BASE_MS, () => 0)).toBe(300);
    expect(retryDelayMs(1, RETRY_BASE_MS, () => 0)).toBe(600);
    expect(retryDelayMs(0, RETRY_BASE_MS, () => 0.5)).toBe(450);
  });
});

describe('retryRead', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns on the first success without waiting', async () => {
    const load = jest.fn().mockResolvedValue('ok');
    await expect(retryRead(load, { random: () => 0 })).resolves.toBe('ok');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('retries a retryable failure up to 3 attempts with backoff', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce({ message: 'Failed to fetch', status: 503 })
      .mockRejectedValueOnce({ message: 'Failed to fetch', status: 503 })
      .mockResolvedValueOnce('recovered');

    const pending = retryRead(load, {
      random: () => 0,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });

    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(300);
    expect(load).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toBe('recovered');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('does not retry a 404', async () => {
    const load = jest.fn().mockRejectedValue({ message: 'missing', status: 404 });
    await expect(retryRead(load, { random: () => 0 })).rejects.toEqual({
      message: 'missing',
      status: 404,
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('stops after 3 failed attempts', async () => {
    const load = jest.fn().mockRejectedValue({ message: 'down', status: 500 });
    const pending = retryRead(load, {
      random: () => 0,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    const assertion = expect(pending).rejects.toEqual({ message: 'down', status: 500 });
    await jest.advanceTimersByTimeAsync(300);
    await jest.advanceTimersByTimeAsync(600);
    await assertion;
    expect(load).toHaveBeenCalledTimes(3);
  });
});
