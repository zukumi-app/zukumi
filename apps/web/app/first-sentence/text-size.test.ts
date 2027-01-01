import { fullSize } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import { fitText } from './text-size';

/** A field whose text needs this many lines at any size, measured as the page shows it. */
function fitted(lines: number): { font: number; shown: number; middle: number } {
  const setProperty = vi.fn<CSSStyleDeclaration['setProperty']>();
  const style = { fontSize: '', height: '', lineHeight: '', paddingTop: '', setProperty };
  const textHeight = (): number => lines * Number.parseFloat(style.lineHeight);
  fitText({ style }, textHeight);
  const enlarged = Number(setProperty.mock.lastCall?.[1]);
  const font = Number.parseFloat(style.fontSize);
  const middle = Number.parseFloat(style.paddingTop) + textHeight() / 2;
  return { font, shown: font / enlarged, middle: middle / enlarged };
}

it.each([
  { lines: 1, size: 24 },
  { lines: 6, size: 20 },
  { lines: 10, size: 12 },
])(
  'BRD-03 AK1: with a text of $lines lines should show size $size of the board in a font phones do not enlarge',
  ({ lines, size }) => {
    const { font, shown, middle } = fitted(lines);

    expect(font).toBeGreaterThanOrEqual(16);
    expect(shown).toBeCloseTo(size * fullSize);
    expect(middle).toBeCloseTo(80 * fullSize);
  },
);
