import { type AnyPaper, kinds, type ObjectOf, type PathCommand, type Rect } from '@zukumi/model';
import { grow } from '../geometry.ts';
import { NOTE_ATTEMPTS } from '../text/index.ts';
import type { Outline } from './draw-item.ts';
import { inkOn } from './ink-name.ts';
import type { KindView } from './kind-view.ts';
import { placedPath } from './paths.ts';

/** Between the edge of the sheet and its marks, so that they stay on it where it is bent. */
const MARGIN = 12;
/** Also below the darker stripe where it sticks. */
const TOP = 20;
const HATCH = { distance: 10, width: 1, opacity: 0.22 } as const;
/** Size of the sign, and of the square it is drawn on. */
const SIGN = { size: 64, grid: 32, line: 2.6 } as const;
/** A sheet with a folded corner. The fold is a line of its own, a bend as sharp ends in a spike. */
const SHEET: readonly PathCommand[] = [
  ['M', 18, 5],
  ['L', 5, 5],
  ['L', 5, 27],
  ['L', 27, 27],
  ['L', 27, 14],
  ['Z'],
  ['M', 18, 5],
  ['L', 18, 14],
  ['L', 27, 14],
];

/** Paper of a note nobody else may read yet. Nobody can hit it, because only its writer changes it. */
export const hiddenSheetView: KindView<'hidden_sheet'> = {
  draw({ props }) {
    const { width, height } = sizeOf(props);
    const { scale } = props;
    const [top, margin] = [TOP * scale, MARGIN * scale];
    const field = { x: margin, y: top, width: width - 2 * margin, height: height - top - margin };
    const size = SIGN.size * scale;
    const unit = size / SIGN.grid;
    const sign = {
      x: (width - size) / 2,
      y: field.y + (field.height - size) / 2,
      width: size,
      height: size,
    };
    return [
      { type: 'paper', color: `note-back-${props.color}`, scale, width, height },
      {
        type: 'path',
        path: diagonalsIn(field, grow(sign, margin), HATCH.distance * scale),
        fill: null,
        stroke: lineOf(props.color, HATCH.width * scale),
        opacity: HATCH.opacity,
      },
      {
        type: 'path',
        path: placedPath(SHEET, unit, sign),
        fill: null,
        stroke: lineOf(props.color, SIGN.line * unit),
      },
    ];
  },

  textBox({ props }) {
    return {
      ...sizeOf(props),
      x: 0,
      y: 0,
      scale: props.scale,
      align: 'center',
      attempts: NOTE_ATTEMPTS,
      color: inkOn(props.color),
      growsTo: null,
    };
  },

  hit: () => null,
  opacity: () => 1,
};

function sizeOf(props: ObjectOf<'hidden_sheet'>['props']): { width: number; height: number } {
  const { width, height } = kinds.hidden_sheet.size(props);
  return { width, height: Number(height) };
}

function lineOf(paper: AnyPaper, width: number): Outline {
  return { color: inkOn(paper, 'meta'), width, style: 'solid' };
}

/** Parallel lines that rise to the right, within a rectangle and around a hole in it. */
function diagonalsIn(field: Rect, hole: Rect, distance: number): PathCommand[] {
  const count = Math.floor((field.width + field.height) / distance);
  return Array.from({ length: count }, (_, index) => (index + 0.5) * distance).flatMap(
    (reach): PathCommand[] => {
      // Across and down add up to the same everywhere on such a line.
      const sum = field.x + field.y + reach;
      const line = (from: number, to: number): PathCommand[] =>
        from < to
          ? [
              ['M', from, sum - from],
              ['L', to, sum - to],
            ]
          : [];
      const [start, end] = crossing(field, sum);
      const [left, right] = crossing(hole, sum);
      if (left >= right) return line(start, end);
      return [...line(start, left), ...line(right, end)];
    },
  );
}

/** From where to where such a line crosses a rectangle. The end comes first if it does not. */
function crossing({ x, y, width, height }: Rect, sum: number): readonly [number, number] {
  return [Math.max(x, sum - y - height), Math.min(x + width, sum - y)];
}
