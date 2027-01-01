import type { Theme } from '../contract.ts';
import { DOT_SHARE, dashShare } from '../dash-patterns.ts';
import type { Outline, PathCommand } from '../kinds/draw-item.ts';
import type { TextLine } from '../text/index.ts';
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

/** Distance of the baseline from the top of its line. */
export function baselineIn({ fontSize, height }: Pick<TextLine, 'fontSize' | 'height'>): number {
  return (height + (ASCENT - DESCENT) * fontSize) / 2;
}

export interface Dashes {
  /** Lengths of dashes and gaps in turn. */
  readonly pattern: readonly number[];
  /** How far into the pattern the line begins. */
  readonly offset: number;
}

/** A closed outline begins half a period after the middle of a dash, an open line right there. */
export function dashesOf(
  path: readonly PathCommand[],
  { width, style }: Pick<Outline, 'width' | 'style'>,
): Dashes | null {
  if (style === 'solid') return null;
  const period = dashPeriod(path, width, style);
  const dash = dashShare[style] * period;
  const dot = DOT_SHARE * period;
  const gap = (period - dash - dot) / 2;
  const isClosed = path.some(([kind]) => kind === 'Z');
  return {
    pattern: style === 'dash_dotted' ? [dash, gap, dot, gap] : [dash, period - dash],
    offset: dash / 2 + (isClosed ? period / 2 : 0),
  };
}

/** Dots are round. Dashes end where they do, or they would grow into their gaps. */
export function capOf({ style }: Pick<Outline, 'style'>): 'butt' | 'round' {
  return style === 'solid' || style === 'dotted' ? 'round' : 'butt';
}

/** A colour in stronger or weaker light, never brighter than white. */
export function lit([red, green, blue, alpha]: Rgba, factor: number): Rgba {
  const [r = 0, g = 0, b = 0] = [red, green, blue].map((part) => Math.min(1, part * factor));
  return [r, g, b, alpha];
}
