import { expect, it } from 'vitest';
import { loadGlyphs } from './glyphs.ts';

it('SVE-06: with the four faces of the board font should load outlines of their own for each', async () => {
  const faces = await Promise.all(
    (['regular', 'bold', 'italic', 'bold_italic'] as const).map(loadGlyphs),
  );

  const outlines = faces.map((glyphs) => glyphs['a']?.[1]);
  expect(outlines).not.toContain(undefined);
  expect(new Set(outlines).size).toBe(4);
});
