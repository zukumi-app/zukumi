import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { z } from '../packages/model/node_modules/zod/index.js';
import { isRecursiveSchema } from '../packages/model/node_modules/zod/v4/core/index.js';
import * as model from '../packages/model/src/index.ts';
import * as service from '../packages/model/src/service.ts';
import { leanZod, placeholderFor } from '../apps/web/build/lean-zod.ts';

function knowsLimits(
  module: unknown,
): module is { readonly aggregateChecks: (schema: unknown) => unknown } {
  return typeof module === 'object' && module !== null && 'aggregateChecks' in module;
}

it('Q-08: with a module replaced should keep every name it offers', () => {
  const source =
    'export function finalize(a) {}\nconst inner = 1;\nexport const process = () => 1;';

  const placeholder = placeholderFor(source);

  expect(placeholder).toContain('export const finalize =');
  expect(placeholder).toContain('export const process =');
  expect(placeholder).not.toContain('inner');
});

it('Q-08: with another way of writing the module should stop the build', () => {
  expect(() => placeholderFor('module.exports = {}')).toThrow('built differently');
});

it.each([
  ['client', true],
  ['ssr', false],
  ['nitro', false],
])('Q-08: with the build for "%s" should apply only to the browser', (name, expected) => {
  expect(leanZod().applyToEnvironment({ name })).toBe(expected);
});

it.each([
  ['the English sentences', '/x/zod/v4/locales/en.js', true],
  ['what follows cycles', '/x/zod/v4/core/memoizer.js', true],
  ['another language', '/x/zod/v4/locales/de.js', false],
  ['the checks themselves', '/x/zod/v4/core/checks.js', false],
])('Q-08: with %s should replace only what nobody reads', (_case, id, expected) => {
  expect(leanZod().load(id) !== null).toBe(expected);
});

it('Q-08, VWC-02 AK1: with a schema asked for its limits should still answer', async () => {
  const { resolve } = createRequire(new URL('../packages/model/package.json', import.meta.url));
  const core = path.join(path.dirname(resolve('zod')), 'v4/core');
  const source = await readFile(path.join(core, 'json-schema-processors.js'), 'utf8');
  const code = placeholderFor(source).replace(
    './util.js',
    pathToFileURL(path.join(core, 'util.js')).href,
  );

  const module: unknown = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  if (!knowsLimits(module)) throw new Error('The code for limits is gone');

  expect(module.aggregateChecks(z.int().min(1).max(30))).toMatchObject({ minimum: 1, maximum: 30 });
});

it('Q-08: with the schemas of the app should find none that contains itself', () => {
  const schemas = [...Object.entries(model), ...Object.entries(service)].flatMap(([name, value]) =>
    value instanceof z.ZodType ? [{ name, schema: value }] : [],
  );

  const recursive = schemas.filter(({ schema }) => isRecursiveSchema(schema));

  expect(schemas.length).toBeGreaterThan(50);
  expect(recursive.map(({ name }) => name)).toEqual([]);
});
