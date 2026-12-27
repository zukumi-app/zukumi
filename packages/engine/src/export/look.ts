import type { Theme } from '../contract.ts';
import type { Outline, PathCommand } from '../kinds/draw-item.ts';
import type { Rgba } from '../render/palette.ts';
import { dashPeriod } from '../render/path-mesh.ts';

export interface Look {
  readonly scheme: Theme;
  /** Whether the lower corners of notes stand off the board. */
  readonly notePaper: 'flat' | 'raised';
}

/** Heights above and below the baseline of the board font, in em. */
const ASCENT = 0.95;
const DESCENT = 0.25;
/** Share of a dash in its period, the rest is the gap. */
const DASH_SHARE = 0.6;

/** Distance of the baseline from the top of its line. */
export function baselineIn({
  fontSize,
  lineHeight,
}: {
  fontSize: number;
  lineHeight: number;
}): number {
  return (lineHeight + (ASCENT - DESCENT) * fontSize) / 2;
}

export interface Dashes {
  readonly dash: number;
  readonly gap: number;
  /** How far into the pattern the line begins. */
  readonly offset: number;
}

/** A closed outline begins in the middle of a gap, an open line in the middle of a dash. */
export function dashesOf(
  path: readonly PathCommand[],
  { width, style }: Pick<Outline, 'width' | 'style'>,
): Dashes | null {
  if (style === 'solid') return null;
  const period = dashPeriod(path, width, style);
  const dash = style === 'dashed' ? DASH_SHARE * period : 0;
  const isClosed = path.some(([kind]) => kind === 'Z');
  return { dash, gap: period - dash, offset: dash / 2 + (isClosed ? period / 2 : 0) };
}

/** A colour in stronger or weaker light, never brighter than white. */
export function lit([red, green, blue, alpha]: Rgba, factor: number): Rgba {
  const [r = 0, g = 0, b = 0] = [red, green, blue].map((part) => Math.min(1, part * factor));
  return [r, g, b, alpha];
}
