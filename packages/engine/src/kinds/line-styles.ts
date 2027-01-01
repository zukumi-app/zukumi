import type { PathCommand, ShapeProps } from '@zukumi/model';
import { areLaterPartsHere, later } from '../later/index.ts';
import type { Outline } from './draw-item.ts';

export type LineStyle = ShapeProps['strokeStyle'];
export interface StyledLine extends Pick<Outline, 'color' | 'width'> {
  readonly style: LineStyle;
}

/** Below this room thin lines would look like a single one. */
const LEAST_GAP = 2;
/** Height of a tooth on a line without width, and what every unit of width adds. */
const TOOTH_HEIGHT = 3;
const TOOTH_GROWTH = 2;

/** Between the middles of both lines of a double one. */
export function doubleDistance(width: number): number {
  return width + Math.max(width, LEAST_GAP);
}

export function toothHeight(width: number): number {
  return TOOTH_HEIGHT + TOOTH_GROWTH * width;
}

/** How far the middle of a line leaves its way. Around an area it does so inwards. */
export function swingOf(width: number, style: LineStyle): number {
  if (style === 'double') return doubleDistance(width);
  return style === 'zigzag' ? toothHeight(width) : 0;
}

/** From one side of everything drawn to the other. */
export function drawnWidth(width: number, style: LineStyle): number {
  return width + swingOf(width, style);
}

/** One line as every output can draw it. */
export interface DrawnLine {
  readonly path: readonly PathCommand[];
  readonly stroke: Outline;
}

/** What shows an outline, the line that bounds its area first. */
export function linesAlong(
  path: readonly PathCommand[],
  { style, ...look }: StyledLine,
): DrawnLine[] {
  if (style !== 'double' && style !== 'zigzag') return [{ path, stroke: { ...look, style } }];
  const stroke = { ...look, style: 'solid' } as const;
  // Until the rest is there, it is a plain line.
  if (!areLaterPartsHere()) return [{ path, stroke }];
  const { doubleLines, toothedLine } = later();
  const paths =
    style === 'double' ? doubleLines(path, look.width) : [toothedLine(path, look.width)];
  return paths.filter(({ length }) => length > 0).map((line) => ({ path: line, stroke }));
}
