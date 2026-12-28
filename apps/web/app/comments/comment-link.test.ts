import { expect, it } from 'vitest';
import { linkedComment } from './comment-link';
import { commentPath, threadWith } from './thread-link';
import { comment, thread } from './test-support';

it('ZUS-07 AK3: with a link to a comment should find it again', () => {
  const { hash, pathname } = new URL(commentPath('board', 'thread'), 'https://example.org');

  expect(pathname).toBe('/boards/board');
  expect(linkedComment(hash)).toBe('thread');
});

it.each(['', '#object=note'])('with "%s" should lead to no comment', (hash) => {
  expect(linkedComment(hash)).toBeNull();
});

const threads = new Map([
  ['first', thread({ id: 'first', comments: [comment({ id: 'one' })] })],
  [
    'second',
    thread({
      id: 'second',
      comments: [comment({ id: 'gone', body: null }), comment({ id: 'two' })],
    }),
  ],
]);

it.each([
  ['a thread', 'second', 'second'],
  ['a comment, as the search does,', 'two', 'second'],
  ['a deleted comment', 'gone', null],
  ['something unknown', 'other', null],
])('SVE-02 AK2: with a link to %s should open the right thread', (_case, id, expected) => {
  expect(threadWith(threads, id)).toBe(expected);
});
