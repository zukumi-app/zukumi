import type { Rect } from '@zukumi/model';
import { intersects, type Size } from '../geometry.ts';
import type { Drawing } from './drawing.ts';
import { textSizesIn } from './readability.ts';
import { range } from '../range.ts';

export const papers = ['a4', 'a3', 'letter'] as const;
export type Paper = (typeof papers)[number];

/** A part of a drawing on one side of paper. All lengths are in millimetres. */
export interface Sheet {
  readonly drawing: Drawing;
  /** The part of the board on it. */
  readonly view: Rect;
  readonly paper: Size;
  readonly picture: Size;
}

const sizes: Readonly<Record<Paper, { readonly short: number; readonly long: number }>> = {
  a4: { short: 210, long: 297 },
  a3: { short: 297, long: 420 },
  letter: { short: 215.9, long: 279.4 },
};
/** Most printers cannot reach the edge of the paper. */
const MARGIN = 10;
const INCH = 25.4;
/** As large as on a screen at 100 %. */
const PER_UNIT = INCH / 96;
/** Printers show nothing finer. */
const PIXELS_PER_MILLIMETRE = 300 / INCH;
const POINTS_PER_MILLIMETRE = 72 / INCH;
/** Rounding must not lead to another sheet with nothing but a hair on it. */
const TOLERANCE = 1e-6;

/** The whole drawing on one sheet, turned so that it gets as large as possible. */
export function onOneSheet(drawing: Drawing, paper: Paper): Sheet {
  const { view } = drawing;
  const [best] = turnsOf(paper, view)
    .map((size) => ({ paper: size, scale: Math.min(PER_UNIT, fitting(view, usable(size))) }))
    .toSorted((a, b) => b.scale - a.scale);
  if (best === undefined) throw new Error('Paper can always be turned.');
  const picture = { width: view.width * best.scale, height: view.height * best.scale };
  return { drawing, view, paper: best.paper, picture };
}

/**
 * The drawing as large as on the screen, on as few sheets as possible, row by row. Sheets without
 * any object are left out.
 */
export function onSeveralSheets(drawing: Drawing, paper: Paper): Sheet[] {
  const { view, groups } = drawing;
  const [best] = turnsOf(paper, view)
    .map((size) => {
      const part = usable(size);
      const width = part.width / PER_UNIT;
      const height = part.height / PER_UNIT;
      const columns = Math.max(1, Math.ceil(view.width / width - TOLERANCE));
      const rows = Math.max(1, Math.ceil(view.height / height - TOLERANCE));
      return { paper: size, width, height, columns, rows };
    })
    .toSorted((a, b) => a.columns * a.rows - b.columns * b.rows);
  if (best === undefined) throw new Error('Paper can always be turned.');
  return range(best.columns * best.rows)
    .map((index): Sheet => {
      const x = view.x + (index % best.columns) * best.width;
      const y = view.y + Math.floor(index / best.columns) * best.height;
      const width = Math.min(best.width, view.x + view.width - x);
      const height = Math.min(best.height, view.y + view.height - y);
      const picture = { width: width * PER_UNIT, height: height * PER_UNIT };
      return { drawing, view: { x, y, width, height }, paper: best.paper, picture };
    })
    .filter((sheet) => groups.some(({ bounds }) => intersects(bounds, sheet.view)));
}

/** Pixels for a unit of the board, so that the printer gets all it can show. */
export function printScale({ view, picture }: Sheet): number {
  return (picture.width / view.width) * PIXELS_PER_MILLIMETRE;
}

/** Height of the smallest text on paper, null without text. */
export function smallestPrintedText(sheets: readonly Sheet[]): number | null {
  const printed = sheets.flatMap(({ drawing, view, picture }) =>
    textSizesIn(drawing).map((size) => size * (picture.width / view.width) * POINTS_PER_MILLIMETRE),
  );
  return printed.length === 0 ? null : printed.reduce((least, size) => Math.min(least, size));
}

/** Both ways to hold the paper, first the one that is like the drawing. */
function turnsOf(paper: Paper, { width, height }: Rect): Size[] {
  const { short, long } = sizes[paper];
  const upright = { width: short, height: long };
  const across = { width: long, height: short };
  return width > height ? [across, upright] : [upright, across];
}

function usable({ width, height }: Size): Size {
  return { width: width - 2 * MARGIN, height: height - 2 * MARGIN };
}

function fitting(view: Rect, room: Size): number {
  return Math.min(room.width / view.width, room.height / view.height);
}
