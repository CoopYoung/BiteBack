import {
  displayNameFromAuthUser,
  isEmptyDisplayName,
  usernameFromAuthUser,
  usernameWithSuffix,
} from '@/lib/oauthProfile';

describe('oauth profile names', () => {
  it('uses the email local part as the username', () => {
    expect(usernameFromAuthUser({ id: 'u1', email: 'ada@biteback.test' })).toBe('ada');
  });

  it('prefers provider full name for display', () => {
    expect(
      displayNameFromAuthUser(
        { id: 'u1', email: 'ada@biteback.test', user_metadata: { full_name: 'Ada Lovelace' } },
        'ada',
      ),
    ).toBe('Ada Lovelace');
  });

  it('does not use an Apple Hide My Email relay id as the username', () => {
    expect(
      usernameFromAuthUser({
        id: 'abcdef12-3456-7890-abcd-ef1234567890',
        email: 'x7k2p9qrst@privaterelay.appleid.com',
      }),
    ).toBe('diner_abcdef12');
  });

  it('adds an id suffix when a username collides', () => {
    expect(usernameWithSuffix('ada', 'abcdef12-3456-7890-abcd-ef1234567890')).toBe('ada_abcdef12');
  });

  it('treats a display name that matches the username as empty', () => {
    expect(isEmptyDisplayName('ada', 'ada')).toBe(true);
    expect(isEmptyDisplayName('Ada Lovelace', 'ada')).toBe(false);
  });
});
