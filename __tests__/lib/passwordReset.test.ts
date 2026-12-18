import { passwordResetRedirect, recoveryTokensFromUrl } from '@/lib/passwordReset';

describe('password reset urls', () => {
  it('uses the page origin so the redirect stays on the allow list', () => {
    expect(passwordResetRedirect('http://127.0.0.1:8089/reset?x=1')).toBe('http://127.0.0.1:8089');
    expect(passwordResetRedirect('not a url')).toBeUndefined();
  });

  it('reads recovery tokens from the email link hash', () => {
    const href =
      'http://127.0.0.1:8089/#access_token=access&refresh_token=refresh&type=recovery';
    expect(recoveryTokensFromUrl(href)).toEqual({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    expect(recoveryTokensFromUrl('http://127.0.0.1:8089/#type=signup')).toBeNull();
  });
});
