import { kinds, padThickness, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { NOTE_ATTEMPTS } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView } from './kind-view.ts';

/** Edges of sheets that show below the topmost one. */
const SHEETS = 4;
/** Length of the lifted corner in relation to the width. */
const CORNER = 0.12;

/** A pile of notes with a visible thickness and one loose corner. */
export const padView: KindView<'pad'> = {
  draw(pad) {
    const { color, scale } = pad.props;
    const { width, height } = topOf(pad);
    const thickness = padThickness * scale;
    const paper = `note-${color}` as const;
    const edges = Array.from({ length: SHEETS }, (_, index): DrawItem => {
      const y = height + ((index + 1) * thickness) / SHEETS;
      return {
        type: 'path',
        path: [
          ['M', 0, y],
          ['L', width, y],
        ],
        fill: null,
        stroke: { color: 'note-meta', width: 0.5 * scale, style: 'solid' },
      };
    });
    const corner = CORNER * width;
    return [
      { type: 'paper', color: paper, scale, width, height: height + thickness },
      ...edges,
      {
        type: 'path',
        path: [
          ['M', width, height - corner],
          ['L', width - corner, height],
          ['L', width - corner, height - corner],
          ['Z'],
        ],
        fill: paper,
        stroke: { color: 'note-meta', width: scale, style: 'solid' },
      },
    ];
  },

  textBox(pad) {
    return {
      ...topOf(pad),
      x: 0,
      y: 0,
      scale: pad.props.scale,
      align: 'center',
      attempts: NOTE_ATTEMPTS,
      color: 'note-ink',
      growsTo: null,
    };
  },

  hit(pad, point, tolerance) {
    const { width, height } = topOf(pad);
    const whole = { x: 0, y: 0, width, height: height + padThickness * pad.props.scale };
    return contains(grow(whole, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};

/** The topmost note. */
function topOf({ props: { format, scale } }: ObjectOf<'pad'>): { width: number; height: number } {
  const props = { ...kinds.note.defaults(), format, scale, x: 0, y: 0, order: '' };
  const { width, height } = kinds.note.size(props);
  return { width, height: Number(height) };
}
