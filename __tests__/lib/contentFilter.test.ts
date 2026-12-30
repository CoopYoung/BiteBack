import {
  OBJECTIONABLE_TEXT_MESSAGE,
  assertAllowedUserText,
  containsObjectionableText,
} from '@/lib/contentFilter';

describe('content filter', () => {
  it('allows ordinary meal captions and review notes', () => {
    expect(containsObjectionableText('Worth the wait at Sample Tacos')).toBe(false);
    expect(containsObjectionableText('Huge portions for the price')).toBe(false);
    expect(() => assertAllowedUserText('Go, Crowd Kitchen')).not.toThrow();
  });

  it('rejects threats and slurs as whole words', () => {
    expect(containsObjectionableText('Kill yourself')).toBe(true);
    expect(containsObjectionableText('you are a rapist')).toBe(true);
    expect(() => assertAllowedUserText('nigger')).toThrow(OBJECTIONABLE_TEXT_MESSAGE);
  });

  it('does not flag a blocked word that is only a substring of another word', () => {
    expect(containsObjectionableText('grape soda')).toBe(false);
    expect(containsObjectionableText('therapist recommended this bowl')).toBe(false);
  });
});
