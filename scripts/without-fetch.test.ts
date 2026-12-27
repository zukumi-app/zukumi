import { expect, it } from 'vitest';
import { $fetch } from '../apps/web/build/missing-fetch.ts';
import { withoutFetch } from '../apps/web/build/without-fetch.ts';

it('Q-08: with the fetch of the framework wanted should bring a placeholder, and nothing else', () => {
  const { resolveId } = withoutFetch();

  expect(resolveId('ofetch')).toMatch(/missing-fetch\.ts$/);
  expect(resolveId('ufo')).toBeNull();
});

it.each([
  ['client', true],
  ['ssr', false],
  ['nitro', false],
])('Q-08: with the build for "%s" should apply only to the browser', (name, expected) => {
  expect(withoutFetch().applyToEnvironment({ name })).toBe(expected);
});

it('Q-08: with somebody calling it should say what to use instead', () => {
  expect(() => $fetch.create()()).toThrow('Use its own requests');
});
