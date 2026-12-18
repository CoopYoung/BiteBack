import { COMMENT_LIMIT, commentBody } from '@/lib/comments';

describe('comment body', () => {
  it('trims and caps a comment', () => {
    expect(commentBody('  hello  ')).toBe('hello');
    expect(commentBody(`  ${'a'.repeat(300)}  `)).toHaveLength(COMMENT_LIMIT);
  });

  it('turns a blank comment into an empty string', () => {
    expect(commentBody('   ')).toBe('');
  });
});
