import {
  expoGoRedirectMessage,
  friendlyOAuthError,
  isAuthCallbackUrl,
  isOwnAuthRedirect,
  isExpoGoRedirect,
  oauthRedirectUri,
  parseAuthCallbackUrl,
} from '@/lib/oauthRedirect';

describe('parseAuthCallbackUrl', () => {
  it('reads a PKCE code from the query string', () => {
    expect(parseAuthCallbackUrl('biteback://auth/callback?code=abc123')).toEqual({
      kind: 'code',
      code: 'abc123',
      isRecovery: false,
    });
  });

  it('reads implicit tokens from the hash', () => {
    expect(
      parseAuthCallbackUrl(
        'https://biteback.example/#access_token=tok&refresh_token=ref&type=signup',
      ),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
  });

  it('marks a recovery code', () => {
    expect(parseAuthCallbackUrl('https://biteback.example/?code=rec&type=recovery')).toMatchObject({
      kind: 'recovery',
      code: 'rec',
      isRecovery: true,
    });
  });

  it('treats access_denied as cancel', () => {
    expect(parseAuthCallbackUrl('biteback://auth/callback?error=access_denied')).toEqual({
      kind: 'cancel',
      message: 'Sign-in was cancelled.',
    });
  });

  it('maps email_exists to a safe linking message', () => {
    const parsed = parseAuthCallbackUrl(
      'biteback://auth/callback?error=email_exists&error_description=Unverified+email',
    );
    expect(parsed?.kind).toBe('error');
    expect(parsed?.message).toMatch(/already has an account/);
  });

  it('ignores a URL with no auth params', () => {
    expect(parseAuthCallbackUrl('biteback://scan')).toEqual({ kind: 'ignored' });
  });

  it('returns null for a missing href and ignores an unreadable value', () => {
    expect(parseAuthCallbackUrl(undefined)).toBeNull();
    expect(parseAuthCallbackUrl('')).toBeNull();
  });

  it('explains a blocked redirect', () => {
    expect(friendlyOAuthError('invalid_request', 'redirect uri is not allowed')).toMatch(/redirect/);
  });

  it('reads recovery tokens from the hash', () => {
    expect(
      parseAuthCallbackUrl(
        'https://biteback.example/#access_token=tok&refresh_token=ref&type=recovery',
      ),
    ).toMatchObject({ kind: 'recovery', accessToken: 'tok', refreshToken: 'ref' });
  });

  it('reports whether a URL is an auth callback', () => {
    expect(isAuthCallbackUrl('biteback://auth/callback?code=abc')).toBe(true);
    expect(isAuthCallbackUrl('biteback://scan')).toBe(false);
    expect(oauthRedirectUri()).toMatch(/auth\/callback|http/);
  });

  it('accepts PKCE codes only from our redirect paths', () => {
    expect(isOwnAuthRedirect('biteback://auth/callback?code=abc')).toBe(true);
    expect(isOwnAuthRedirect('exp://127.0.0.1:8081/--/auth/callback?code=abc')).toBe(true);
    expect(isOwnAuthRedirect('https://biteback.example/?code=recovery')).toBe(true);
    expect(isOwnAuthRedirect('biteback://scan?code=stolen')).toBe(false);
  });
});

describe('oauth redirect helpers', () => {
  it('detects an Expo Go redirect', () => {
    expect(isExpoGoRedirect('exp://127.0.0.1:8081/--/auth/callback')).toBe(true);
    expect(isExpoGoRedirect('biteback://auth/callback')).toBe(false);
    expect(expoGoRedirectMessage('exp://127.0.0.1:8081/--/auth/callback')).toMatch(/exp:\/\//);
  });

  it('explains an unconfigured provider', () => {
    expect(friendlyOAuthError('unsupported_provider', 'provider is not enabled')).toMatch(
      /not configured/,
    );
  });
});
