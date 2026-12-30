/**
 * Mock Supabase client for testing.
 * Each method returns a chainable builder that resolves to { data, error }.
 * Tests can override responses via mockResolvedValue on individual methods.
 */

type MockResponse = { data: unknown; error: null } | { data: null; error: { message: string } };

function createQueryBuilder(defaultResponse: MockResponse = { data: [], error: null }) {
  const builder: Record<string, jest.Mock> = {};

  const chainMethods = [
    'select', 'insert', 'update', 'delete', 'upsert',
    'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike',
    'in', 'is', 'filter', 'not', 'or', 'and',
    'order', 'limit', 'range', 'single', 'maybeSingle',
    'csv', 'count',
  ];

  // Every chain method returns the builder itself
  for (const method of chainMethods) {
    builder[method] = jest.fn().mockReturnValue(builder);
  }

  // The builder is also a thenable that resolves to the default response
  builder.then = jest.fn((resolve: (val: MockResponse) => void) => {
    resolve(defaultResponse);
    return builder;
  });

  // Allow overriding the final response
  builder._setResponse = jest.fn((response: MockResponse) => {
    builder.then = jest.fn((resolve: (val: MockResponse) => void) => {
      resolve(response);
      return builder;
    });
    // Also make single/maybeSingle resolve with the response
    builder.single.mockReturnValue({ ...builder, then: builder.then });
    builder.maybeSingle.mockReturnValue({ ...builder, then: builder.then });
  });

  // Make single() and maybeSingle() also resolve
  builder.single.mockImplementation(() => {
    return { ...builder, then: builder.then };
  });
  builder.maybeSingle.mockImplementation(() => {
    return { ...builder, then: builder.then };
  });

  return builder;
}

const mockAuth = {
  getSession: jest.fn().mockResolvedValue({
    data: { session: null },
    error: null,
  }),
  getUser: jest.fn().mockResolvedValue({
    data: { user: null },
    error: null,
  }),
  signUp: jest.fn().mockResolvedValue({
    data: { user: null },
    error: null,
  }),
  signInWithPassword: jest.fn().mockResolvedValue({
    data: { user: null, session: null },
    error: null,
  }),
  signOut: jest.fn().mockResolvedValue({ error: null }),
  onAuthStateChange: jest.fn().mockReturnValue({
    data: {
      subscription: { unsubscribe: jest.fn() },
    },
  }),
  signInWithOAuth: jest.fn().mockResolvedValue({ data: { url: null }, error: null }),
  signInWithIdToken: jest.fn().mockResolvedValue({ data: { user: null, session: null }, error: null }),
  exchangeCodeForSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
  setSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
  updateUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
};

const mockStorage = {
  from: jest.fn().mockReturnValue({
    upload: jest.fn().mockResolvedValue({ error: null }),
    getPublicUrl: jest.fn().mockReturnValue({
      data: { publicUrl: 'https://example.com/test-image.jpg' },
    }),
    remove: jest.fn().mockResolvedValue({ error: null }),
    list: jest.fn().mockResolvedValue({ data: [], error: null }),
  }),
};

const mockChannel = {
  on: jest.fn().mockReturnThis(),
  subscribe: jest.fn().mockReturnThis(),
};

export const mockSupabase = {
  auth: mockAuth,
  storage: mockStorage,
  from: jest.fn().mockImplementation(() => createQueryBuilder()),
  channel: jest.fn().mockReturnValue(mockChannel),
  removeChannel: jest.fn(),
  rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
  functions: {
    invoke: jest.fn().mockResolvedValue({ data: null, error: { message: 'unavailable' } }),
  },
};

// Reset all mocks between tests
export function resetSupabaseMocks() {
  mockAuth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mockAuth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mockAuth.signUp.mockResolvedValue({ data: { user: null }, error: null });
  mockAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: null });
  mockAuth.signOut.mockResolvedValue({ error: null });
  mockAuth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mockAuth.signInWithOAuth.mockResolvedValue({ data: { url: null }, error: null });
  mockAuth.signInWithIdToken.mockResolvedValue({ data: { user: null, session: null }, error: null });
  mockAuth.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: null });
  mockAuth.setSession.mockResolvedValue({ data: { session: null }, error: null });
  mockAuth.updateUser.mockResolvedValue({ data: { user: null }, error: null });
  mockSupabase.from.mockImplementation(() => createQueryBuilder());
  mockSupabase.rpc.mockReset();
  mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
  mockSupabase.functions.invoke.mockReset();
  mockSupabase.functions.invoke.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
}

export { createQueryBuilder };
