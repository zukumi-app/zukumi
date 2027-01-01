import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, it } from 'vitest';
import { neverDrawnByServer, withoutHydration } from '../apps/web/build/without-hydration.ts';

const { resolve } = createRequire(new URL('../apps/web/package.json', import.meta.url));
const entry = path.join(path.dirname(resolve('nuxt/package.json')), 'dist/app/entry.js');

it('Q-08: with the start of the framework should never expect a page drawn by a server', () => {
  const source = readFileSync(entry, 'utf8');

  const { code } = withoutHydration().transform(source, entry) ?? { code: '' };

  expect(code).toContain('const isSSR = false;');
  expect(code.split('\n')).toHaveLength(source.split('\n').length);
});

it('Q-08: with another file should leave it as it is', () => {
  expect(withoutHydration().transform('const isSSR = Boolean(1);', '/app/entry.js')).toBeNull();
});

it('Q-08: with another way of starting should stop the build', () => {
  expect(() => neverDrawnByServer('createApp()')).toThrow('starts differently');
});

it.each([
  ['client', true],
  ['ssr', false],
  ['nitro', false],
])('Q-08: with the build for "%s" should apply only to the browser', (name, expected) => {
  expect(withoutHydration().applyToEnvironment({ name })).toBe(expected);
});
