import { expect, it } from 'vitest';
import { internalPath } from './return-path';

it.each(['/', '/boards/1', '/boards/1?at=note#top'])(
  'ZUG-02 AK5: with "%s" should keep it',
  (path) => {
    expect(internalPath(path)).toBe(path);
  },
);

it.each([
  'https://example.org/',
  '//example.org/x',
  '/\\example.org/x',
  'javascript:alert(1)',
  'boards/1',
  undefined,
  ['/a', '/b'],
])('ZUG-02 AK6: with the target %j should lead to the overview', (target) => {
  expect(internalPath(target)).toBe('/');
});
