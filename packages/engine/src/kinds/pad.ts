import { kinds, padThickness, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { NOTE_ATTEMPTS } from '../text/index.ts';
import type { DrawItem, Outline, PathCommand } from './draw-item.ts';
import { inkOn } from './ink-name.ts';
import type { KindView } from './kind-view.ts';
import { placedPath } from './paths.ts';

/** How far the sheets below reach out to the right and downwards, at scale 1. */
const DEPTH = 20;
/** Edges of single sheets that show there. */
const SHEETS = [4, 8, 12, 16];
/** The folded corner, at rest and while somebody points at the pad. */
const FOLD = { rest: 58, lifted: 92 } as const;
/** The spine that holds the sheets together, and the line below it along which they come off. */
const SPINE = { height: 24, tearLine: 30 } as const;

/** A thick block of notes with a glued spine, a line to tear along and a corner folded over. */
export const padView: KindView<'pad'> = {
  draw(pad, { expanded }) {
    const { color, scale } = pad.props;
    const { width, height } = topOf(pad);
    const [right, bottom] = [width - DEPTH, height + padThickness - DEPTH];
    const fold = expanded ? FOLD.lifted : FOLD.rest;
    const paper = `note-${color}` as const;
    const block = blockOf(right, bottom);
    const items: DrawItem[] = [
      ink(placedPath(block, 1, { x: 1, y: 4 }), 0.14),
      { type: 'path', path: block, fill: paper, stroke: null },
      ink(block, 0.12),
      ...SHEETS.map((by) =>
        line(
          [
            ['M', by, bottom + by],
            ['L', right + by, bottom + by],
            ['L', right + by, by],
          ],
          0.5,
        ),
      ),
      line(block, 0.55),
      ...topSheet({ right, bottom, fold }, paper, `note-back-${color}`),
      ink(
        [
          ['M', 0, 0],
          ['L', right, 0],
          ['L', right + DEPTH, DEPTH],
          ['L', right + DEPTH, DEPTH + SPINE.height],
          ['L', right, SPINE.height],
          ['L', 0, SPINE.height],
          ['Z'],
        ],
        0.62,
      ),
      line(
        [
          ['M', 0, SPINE.tearLine],
          ['L', right, SPINE.tearLine],
        ],
        0.5,
        { width: 1.5, style: 'dashed' },
      ),
    ];
    return items.map((item) => scaled(item, scale));
  },

  textBox(pad) {
    return {
      ...topOf(pad),
      x: 0,
      y: 0,
      scale: pad.props.scale,
      align: 'center',
      attempts: NOTE_ATTEMPTS,
      color: inkOn(pad.props.color),
      growsTo: null,
    };
  },

  hit(pad, point, tolerance) {
    const { width, height } = kinds.pad.size(pad.props);
    const whole = { x: 0, y: 0, width, height: Number(height) };
    return contains(grow(whole, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};

/** The topmost note, at scale 1. */
function topOf({ props: { format } }: ObjectOf<'pad'>): { width: number; height: number } {
  const props = { ...kinds.note.defaults(), format, scale: 1, x: 0, y: 0, order: '' };
  const { width, height } = kinds.note.size(props);
  return { width, height: Number(height) };
}

/** Around the whole block, with its right and its lower side. */
function blockOf(right: number, bottom: number): PathCommand[] {
  return [
    ['M', 0, 0],
    ['L', right, 0],
    ['L', right + DEPTH, DEPTH],
    ['L', right + DEPTH, bottom + DEPTH],
    ['L', DEPTH, bottom + DEPTH],
    ['L', 0, bottom],
    ['Z'],
  ];
}

interface TopSheet {
  readonly right: number;
  readonly bottom: number;
  /** Length of the folded corner. */
  readonly fold: number;
}

type Paper = Extract<DrawItem, { type: 'path' }>['fill'];

/** The topmost sheet with its corner folded over, and the next one in the gap. */
function topSheet({ right, bottom, fold }: TopSheet, paper: Paper, below: Paper): DrawItem[] {
  const [x, y] = [right - fold, bottom - fold];
  const next: PathCommand[] = [
    ['M', 0, 0],
    ['L', right, 0],
    ['L', right, bottom],
    ['L', 0, bottom],
    ['Z'],
  ];
  const sheet: PathCommand[] = [
    ['M', 0, 0],
    ['L', right, 0],
    ['L', right, y],
    ['L', x, bottom],
    ['L', 0, bottom],
    ['Z'],
  ];
  const corner: PathCommand[] = [
    ['M', right, y],
    ['Q', x + fold * 0.3, y + fold * 0.02, x + 2, y + 2],
    ['Q', x + fold * 0.02, y + fold * 0.3, x, bottom],
    ['Z'],
  ];
  const shadow = (by: number): DrawItem =>
    ink(
      [['M', right, y], ['L', right, y + by], ['L', x + by, bottom], ['L', x, bottom], ['Z']],
      0.08,
    );
  return [
    { type: 'path', path: next, fill: below, stroke: null },
    line(next, 0.45),
    ...[4, 8, 12].map(shadow),
    { type: 'path', path: sheet, fill: paper, stroke: null },
    line(sheet, 0.3),
    { type: 'path', path: corner, fill: paper, stroke: null },
    { type: 'path', path: corner, fill: 'note-white', stroke: null, opacity: 0.5 },
    line(corner, 0.45, { width: 1.2 }),
  ];
}

/** Darkens the paper below it, whatever its colour. */
function ink(path: readonly PathCommand[], opacity: number): DrawItem {
  return { type: 'path', path, fill: 'note-ink', stroke: null, opacity };
}

function line(
  path: readonly PathCommand[],
  opacity: number,
  look: Partial<Pick<Outline, 'width' | 'style'>> = {},
): DrawItem {
  const stroke = { color: 'note-ink', width: 1, style: 'solid', ...look } as const;
  return { type: 'path', path, fill: null, stroke, opacity };
}

function scaled(item: DrawItem, scale: number): DrawItem {
  if (item.type !== 'path') return item;
  const { path, stroke } = item;
  return {
    ...item,
    path: placedPath(path, scale, { x: 0, y: 0 }),
    stroke: stroke === null ? null : { ...stroke, width: stroke.width * scale },
  };
}
