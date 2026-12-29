import { describe, expect, it } from 'vitest';
import { createMeasure, loadBoardFont } from './measure.ts';
import { quietPencil } from '../test-support.ts';

/** Only loading is used. */
function documentWith(count: number): Parameters<typeof loadBoardFont>[0] {
  const load = () => Promise.resolve(Array.from({ length: count }, () => ({})));
  return { readyState: 'complete', defaultView: null, fonts: { load } };
}

/** Its text is one pixel wider than the font is high, as if it had a fixed space around it. */
function spacedPencil(): Parameters<typeof createMeasure>[0] {
  return {
    ...quietPencil,
    font: '',
    measureText() {
      return { width: Number(/([\d.]+)px/.exec(this.font)?.[1]) + 1 };
    },
  };
}

describe('widths on a screen with more pixels', () => {
  it.each([
    { text: 'Ж', width: 21 },
    { text: '🎉', width: 20.5 },
  ])('OBJ-01 AK1: with $text should measure at the size the document uses', ({ text, width }) => {
    const habits = {
      ...{ fontScale: 2, letterScale: 1, language: 'en' },
      ...{ roundsUp: false, hasSixtieths: false },
    };
    const measure = createMeasure(spacedPencil(), habits, () => 0);

    expect(measure.advance(text, 20, 'regular')).toBe(width);
  });
});

describe('board font', () => {
  it('with both files declared should resolve', async () => {
    await expect(loadBoardFont(documentWith(2))).resolves.toBeUndefined();
  });

  it('with the style sheet missing should fail instead of measuring another font', async () => {
    await expect(loadBoardFont(documentWith(0))).rejects.toThrow('The board font is not declared.');
  });
});
