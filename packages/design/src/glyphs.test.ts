import { expect, it } from 'vitest';
import { loadGlyphs } from './glyphs.ts';
import { tokens } from './index.ts';

it('SVE-06: with each face of the board should load outlines of their own for each', async () => {
  const faces = await Promise.all(
    (['regular', 'bold', 'italic', 'bold_italic', 'mono'] as const).map(loadGlyphs),
  );

  const outlines = faces.map((glyphs) => glyphs['a']?.[1]);
  expect(outlines).not.toContain(undefined);
  expect(new Set(outlines).size).toBe(5);
});

it('with a program should have letters that are all equally wide', async () => {
  const glyphs = await loadGlyphs('mono');

  const widths = new Set(Object.values(glyphs).map(([advance]) => advance));
  expect(widths).toEqual(new Set([Number.parseFloat(tokens.typography.code.letterWidth) * 1000]));
});
