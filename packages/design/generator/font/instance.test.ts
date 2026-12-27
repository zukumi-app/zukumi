import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { type Glyph, readInstance } from './instance.ts';

const fonts = new URL(
  '../../../../apps/web/node_modules/@fontsource-variable/figtree/files/',
  import.meta.url,
);
const fileOf = (name: string) => readFileSync(new URL(`figtree-${name}.woff2`, fonts));

/** Width, then left, bottom, right and top of all points, as the text system of macOS reads them. */
const upright = [
  ['a', 300, [501, 45, -12, 441, 512]],
  ['ä', 300, [501, 45, -12, 441, 710]],
  ['ß', 300, [555, 75, 0, 505, 712]],
  ['€', 300, [649, 20, -12, 609, 712]],
  ['a', 450, [513.1, 39.3, -12, 458, 512]],
  ['ä', 450, [511.2, 39, -12, 458, 718]],
  ['ß', 450, [567.2, 68.2, 0, 522.9, 712]],
  ['€', 450, [666.2, 17.7, -12, 631.9, 712]],
  ['a', 700, [533, 30, -12, 486, 512]],
  ['ä', 700, [528, 30, -12, 486, 731]],
  ['ß', 700, [587.4, 57, 0, 552.4, 712]],
  ['€', 700, [694.6, 14, -12, 669.6, 712]],
] as const;
const italic = [
  ['a', 300, [583, 41, -12, 550, 512]],
  ['ß', 300, [555, 33, 0, 540, 712]],
  ['a', 450, [588.2, 33.8, -12, 562, 512]],
  ['ß', 450, [567.2, 26.2, 0, 556.3, 712]],
  ['a', 700, [596.8, 21.8, -12, 581.8, 512]],
  ['ß', 700, [587.4, 15, 0, 583.2, 712]],
] as const;
const extended = [
  [300, [280, 20, 0, 260, 700]],
  [450, [282.3, 15.5, 0, 266.8, 700]],
  [700, [286, 8, 0, 278, 700]],
] as const;

function sizesOf(glyph: Glyph | undefined): number[] {
  const points = glyph?.contours.flat() ?? [];
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return [glyph?.advance ?? 0, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Other systems round every part of a glyph, so one unit of a thousand may be missing. */
function expectClose(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) => {
    expect(Math.abs(value - (expected[index] ?? Number.NaN))).toBeLessThanOrEqual(1);
  });
}

it.each(upright)(
  'SVE-06 AK1: with "%s" at weight %i should yield the outline of the font',
  (character, weight, sizes) => {
    const { glyphs } = readInstance(fileOf('latin-wght-normal'), weight);

    expectClose(sizesOf(glyphs.get(character.codePointAt(0) ?? 0)), sizes);
  },
);

it.each(italic)(
  'SVE-06 AK1: with italic "%s" at weight %i should yield the outline of the font',
  (character, weight, sizes) => {
    const { glyphs } = readInstance(fileOf('latin-wght-italic'), weight);

    expectClose(sizesOf(glyphs.get(character.codePointAt(0) ?? 0)), sizes);
  },
);

it.each(extended)(
  'SVE-06 AK1: with "ł" from the second file at weight %i should yield the outline of the font',
  (weight, sizes) => {
    const { glyphs } = readInstance(fileOf('latin-ext-wght-normal'), weight);

    expectClose(sizesOf(glyphs.get('ł'.codePointAt(0) ?? 0)), sizes);
  },
);

it('with a weight outside of the font should fail', () => {
  expect(() => readInstance(fileOf('latin-wght-normal'), 950)).toThrow('no such weight');
});

it('with another file than a font should fail', () => {
  expect(() => readInstance(new Uint8Array(64), 450)).toThrow('no font in the format WOFF2');
});
