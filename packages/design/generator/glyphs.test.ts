import { expect, it } from 'vitest';
import { boardWeights, renderFaces } from './faces.ts';
import type { Contour, FontInstance } from './font/instance.ts';
import { renderGlyphs } from './glyphs.ts';

const on = (x: number, y: number) => ({ x, y, isOnLine: true });
const beside = (x: number, y: number) => ({ x, y, isOnLine: false });

function font(characters: Record<string, readonly Contour[]>, unitsPerEm = 1000): FontInstance {
  const glyphs = Object.entries(characters).map(
    ([character, contours]) =>
      [character.codePointAt(0) ?? 0, { advance: 500.4, contours }] as const,
  );
  return { unitsPerEm, glyphs: new Map(glyphs) };
}

const render = (files: readonly FontInstance[]) =>
  renderGlyphs(files, { font: 'Test', copyright: '2026 Nobody' });

it('with straight lines should close the outline', () => {
  const module = render([font({ a: [[on(0, 0), on(100, 0), on(100, 50.6)]] })]);

  expect(module).toContain(`"a": [500, 'M0 0L100 0L100 51L0 0Z']`);
});

it('with two points beside the line should add the one between them', () => {
  const module = render([font({ a: [[on(0, 0), beside(0, 100), beside(100, 100)]] })]);

  expect(module).toContain("'M0 0Q0 100 50 100Q100 100 0 0Z'");
});

it('with no point on the line should start between two of them', () => {
  const module = render([font({ a: [[beside(0, 0), beside(100, 0), beside(100, 100)]] })]);

  expect(module).toContain("'M50 50Q0 0 50 0Q100 0 100 50Q100 100 50 50Z'");
});

it('with a character in both files should take the first one', () => {
  const module = render([font({ a: [] }), font({ a: [[on(1, 1), on(2, 2)]], b: [] })]);

  expect(module).toContain(`"a": [500, '']`);
});

it('with a font of another size should fail', () => {
  expect(() => render([font({}, 2048)])).toThrow('another size');
});

it('with the faces of the board should name the licence of the font in each file', async () => {
  const files = Object.values(await renderFaces({ regular: 450, bold: 700 }));

  expect(files).toHaveLength(5);
  for (const file of files) expect(file).toContain('SIL Open Font License, Version 1.1');
});

it('with a design document without weights should fail', () => {
  expect(() => boardWeights({ typography: { board: { fontWeight: 450 } } })).toThrow('weights');
});
