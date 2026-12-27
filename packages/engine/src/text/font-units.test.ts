import { describe, expect, it } from 'vitest';
import { createCommonWidth } from './font-units.ts';

/** Widths in font units as the font has them, between whole numbers. */
const exact: Readonly<Record<string, number>> = { A: 681.72, V: 668.91, a: 513.09, ' ': 245.47 };
const KERNING_AV = -20.4;

type Measured = (text: string, fontSize: number) => number;

/** A browser that rounds each letter in its own way. */
function browser(round: (pixels: number) => number): Measured {
  return (text, fontSize) => {
    const letters = Array.from(text, (letter) =>
      round(((exact[letter] ?? 0) * fontSize) / 1000),
    ).reduce((sum, width) => sum + width, 0);
    const kerned = text.split('AV').length - 1;
    return letters + (kerned * KERNING_AV * fontSize) / 1000;
  };
}

const withoutRounding = browser((pixels) => pixels);
const withSixtieths = browser((pixels) => Math.round(pixels * 60) / 60);

describe('widths in font units', () => {
  it('OBJ-01 AK1: with browsers that round differently should give both the same width', () => {
    const text = 'a AVa a AV';
    const [one, other] = [withoutRounding, withSixtieths].map((measured) =>
      createCommonWidth(measured)(text, 18),
    );

    expect(one).toBe(other);
    expect(withoutRounding(text, 18)).not.toBe(withSixtieths(text, 18));
  });

  it('with letters that stand closer together should include their kerning', () => {
    expect(createCommonWidth(withoutRounding)('AV', 100)).toBeCloseTo((682 + 669 - 20) / 10);
  });

  it('with an empty text should have no width', () => {
    expect(createCommonWidth(withoutRounding)('', 18)).toBe(0);
  });

  it.each(['a👍', 'aم', 'e\u0301', 'Leih\u00ADschein'])(
    'with "%s", whose shape or width depends on more than its letters, should leave it to the browser',
    (text) => {
      expect(createCommonWidth(withoutRounding)(text, 18)).toBeNull();
    },
  );

  it('with a letter from a font that spaces small text more widely should leave it to the browser', () => {
    const spaced: Measured = (text, fontSize) =>
      withoutRounding(text, fontSize) + (text.includes('a') && fontSize < 20 ? 0.1 : 0);

    expect(createCommonWidth(spaced)('Aa', 18)).toBeNull();
    expect(createCommonWidth(spaced)('AV', 18)).not.toBeNull();
  });
});
