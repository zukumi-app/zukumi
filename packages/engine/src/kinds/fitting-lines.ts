import type { LaidOutText } from './draw-item.ts';

/** Only the lines that fit completely into the height. */
export function fittingLines(text: LaidOutText, height: number): LaidOutText {
  const { layout } = text;
  const lines = layout.lines.slice(0, Math.floor(height / layout.lineHeight));
  return { ...text, layout: { ...layout, lines } };
}
