import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  installUnhandledRejectionHandler,
  logAppError,
  reportAppError,
  resetUnhandledRejectionHandlerForTests,
} from '@/lib/api/errors';

describe('reportAppError', () => {
  const originalDemo = process.env.EXPO_PUBLIC_DEMO;

  beforeEach(() => {
    resetSupabaseMocks();
    mockSupabase.from.mockClear();
    delete process.env.EXPO_PUBLIC_DEMO;
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockResolvedValue({ error: null }),
    });
  });

  afterEach(() => {
    if (originalDemo === undefined) delete process.env.EXPO_PUBLIC_DEMO;
    else process.env.EXPO_PUBLIC_DEMO = originalDemo;
  });

  it('inserts a clipped crash report and never throws', async () => {
    await expect(
      reportAppError({
        message: 'm'.repeat(600),
        stack: 's'.repeat(5000),
        screen: 'home',
      }),
    ).resolves.toBeUndefined();

    expect(mockSupabase.from).toHaveBeenCalledWith('app_errors');
    const insert = mockSupabase.from.mock.results[0]?.value.insert as jest.Mock;
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'm'.repeat(500),
        stack: 's'.repeat(4000),
        screen: 'home',
      }),
    );
  });

  it('swallows insert failures', async () => {
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockRejectedValue(new Error('network')),
    });
    await expect(reportAppError({ message: 'boom' })).resolves.toBeUndefined();
  });

  it('skips the write in demo mode', async () => {
    process.env.EXPO_PUBLIC_DEMO = '1';
    await reportAppError({ message: 'demo crash' });
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('logs without awaiting the insert', () => {
    logAppError({ message: 'async crash', screen: 'scan' });
    expect(mockSupabase.from).toHaveBeenCalledWith('app_errors');
  });
});

describe('installUnhandledRejectionHandler', () => {
  beforeEach(() => {
    resetUnhandledRejectionHandlerForTests();
    resetSupabaseMocks();
    mockSupabase.from.mockClear();
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockResolvedValue({ error: null }),
    });
  });

  it('records an unhandled rejection reason', () => {
    installUnhandledRejectionHandler();
    const event = { reason: new Error('lost promise') } as PromiseRejectionEvent;
    window.dispatchEvent?.(
      Object.assign(new Event('unhandledrejection'), event),
    );
    const handler = (
      globalThis as typeof globalThis & {
        onunhandledrejection?: (event: { reason: unknown }) => void;
      }
    ).onunhandledrejection;
    handler?.({ reason: new Error('lost promise') });
    expect(mockSupabase.from).toHaveBeenCalledWith('app_errors');
  });
});
