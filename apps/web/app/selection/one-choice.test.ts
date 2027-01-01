import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const app = join(import.meta.dirname, '..');
const templates = readdirSync(app, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.vue'))
  .map((path) => ({
    path: path.replaceAll('\\', '/'),
    code: readFileSync(join(app, path), 'utf8'),
  }));

/** Whatever offers colours or text sizes by itself, instead of leaving it to the one choice. */
it.each([
  ['swatches', /<ColorSwatches\b/, ['selection/ColorPanel.vue']],
  ['a colour picker', /type="color"|<U?ColorPicker\b/, ['selection/FreeColorFields.vue']],
  ['the usual text sizes', /\blistedSizes\b/, ['selection/TextSizePanel.vue']],
  ['a field for a text size', /<TextSizeField\b/, ['selection/TextSizePanel.vue']],
  ['the named colours in a list of its own', /v-for="[^"]*\b(ink|paper|marker)Colors\b/, []],
])('with %s should only have the shared choice', (_case, pattern, expected) => {
  const found = templates.filter(({ code }) => pattern.test(code)).map(({ path }) => path);

  expect(found).toEqual(expected);
});
