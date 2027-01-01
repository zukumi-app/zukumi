import { linesWithin } from '../text/index.ts';
import type { LaidOutText } from './draw-item.ts';

/** Only the lines that fit completely into the height. */
export function fittingLines(text: LaidOutText, height: number): LaidOutText {
  const { layout } = text;
  return { ...text, layout: { ...layout, lines: linesWithin(layout, height) } };
}
