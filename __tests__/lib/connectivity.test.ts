import {
  isOnline,
  recordNetworkFailure,
  recordNetworkSuccess,
  resetConnectivityForTests,
  startConnectivityTracking,
  stopConnectivityTracking,
  subscribeConnectivity,
} from '@/lib/connectivity';

describe('connectivity tracker', () => {
  beforeEach(() => {
    resetConnectivityForTests();
    stopConnectivityTracking();
  });

  afterEach(() => {
    stopConnectivityTracking();
    resetConnectivityForTests();
  });

  it('starts online and stays online after a success', () => {
    expect(isOnline()).toBe(true);
    recordNetworkSuccess();
    expect(isOnline()).toBe(true);
  });

  it('goes offline after consecutive network failures and recovers on success', () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeConnectivity((online) => seen.push(online));

    recordNetworkFailure(new TypeError('Failed to fetch'));
    expect(isOnline()).toBe(true);

    recordNetworkFailure(new TypeError('Failed to fetch'));
    expect(isOnline()).toBe(false);

    recordNetworkSuccess();
    expect(isOnline()).toBe(true);
    expect(seen).toEqual([false, true]);
    unsubscribe();
  });

  it('does not treat an HTTP error object as a transport failure', () => {
    recordNetworkFailure({ message: 'JWT expired', status: 401 });
    recordNetworkFailure({ message: 'JWT expired', status: 401 });
    expect(isOnline()).toBe(true);
  });

  it('uses navigator offline and online events on web', () => {
    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    startConnectivityTracking();
    expect(isOnline()).toBe(false);

    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    if (typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('online'));
    } else {
      recordNetworkSuccess();
    }
    expect(isOnline()).toBe(true);

    if (original) Object.defineProperty(Navigator.prototype, 'onLine', original);
  });
});
