import { expect, it } from 'vitest';
import { withoutLaterTables } from '../apps/web/build/without-later-tables.ts';

const transform = (code: string, id: string): string | null =>
  withoutLaterTables('later').transform(code, id);
const options = '/app/i18n-options.mjs';

it('Q-08: with tables listed for compiling only should leave out just these', () => {
  const code =
    'export const loaders = { "de": [{ key: "a" }], "later": [{ key: "b" }, { key: "c" }] }';

  expect(transform(code, options)).toBe(
    'export const loaders = { "de": [{ key: "a" }], "later": [] }',
  );
});

it('Q-08: with another module should leave it alone', () => {
  expect(transform('const later = 1', '/app/other.ts')).toBeNull();
});

it('Q-08: with another way of listing them should stop the build', () => {
  expect(() => transform('export const loaders = {}', options)).toThrow('differently');
});
