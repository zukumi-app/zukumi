import { expect, it } from 'vitest';
import { ownPathOf } from './return-path.ts';

it.each(['/', '/boards/1?view=list#note', '/boards/%2F%2Fexample.org'])(
  'ZUG-02 AK6: with the own path %s should return to it',
  (path) => {
    expect(ownPathOf(path)).toBe(path);
  },
);

it.each([
  ['no wish', undefined],
  ['an empty wish', ''],
  ['another site', 'https://example.org/boards'],
  ['another site without a scheme', '//example.org'],
  ['a backslash', '/\\example.org'],
  ['a tab between the slashes', '/\t/example.org'],
  ['dot segments before the host', '/.//example.org'],
  ['parent segments before the host', '/boards/..//example.org'],
  ['a script', 'javascript:alert(1)'],
  ['a relative path', 'boards'],
  ['an unreadable address', '//['],
])('ZUG-02 AK6: with %s should return to the overview', (_case, wish) => {
  expect(ownPathOf(wish)).toBe('/');
});
