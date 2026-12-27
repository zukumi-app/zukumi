import { kinds, stackThickness, type ObjectOf, type Rect } from '@zukumi/model';
import { contains, grow, type Size, union } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView, SizeOf } from './kind-view.ts';
import { rectanglePath, roundedPath } from './paths.ts';

type Stack = ObjectOf<'stack'>;

/** Around the notes of an open stack. */
const ROOM = 12;
const RADIUS = 12;
/** More lower notes cannot be told apart. */
const MOST_SHEETS = 2;
/** Above the upper left corner, where neither notes nor signs of others lie. */
const COUNT = { fontSize: 14, room: 8, height: 22, distance: 6 };
/** Share of its width by which a note in an open stack sticks out below the next one. */
const STEP = 0.5;
/** With more notes than this they move closer together, so that the stack does not get wider. */
const WIDEST = 11;

/** Of every note in the stack. */
export function noteSizeIn({ props }: Stack): Size {
  const { format, scale } = props;
  const size = kinds.note.size({ ...kinds.note.defaults(), x: 0, y: 0, order: '', format, scale });
  return { width: size.width, height: Number(size.height) };
}

/** From the corner of the stack to that of each note, the top one first. */
export function placesInStack(stack: Stack, count: number): number[] {
  if (stack.props.fan === 'closed') return Array.from({ length: count }, () => 0);
  const { width } = noteSizeIn(stack);
  const step = width * STEP * Math.min(1, (WIDEST - 1) / Math.max(1, count - 1));
  return Array.from({ length: count }, (_, index) => (count - 1 - index) * step);
}

export function stackSize(stack: Stack, count: number): Size {
  const { width, height } = noteSizeIn(stack);
  const { fan, scale } = stack.props;
  const [farthest = 0] = placesInStack(stack, count);
  return {
    width: width + farthest,
    height: height + (fan === 'closed' ? stackThickness * scale : 0),
  };
}

function countPlace(stack: Stack, sizeOf: SizeOf): Rect {
  const width = Math.max(COUNT.height, sizeOf('count').width + 2 * COUNT.room);
  const around = overhangOf(stack);
  return { x: -around, y: -around - COUNT.distance - COUNT.height, width, height: COUNT.height };
}

function overhangOf({ props }: Stack): number {
  return props.fan === 'open' ? ROOM : 0;
}

export const stackView: KindView<'stack'> = {
  captions: (_, { count }) => ({ count: String(count) }),

  textBox(stack, _field, _way, sizeOf) {
    const { x, y } = countPlace(stack, sizeOf);
    return {
      x: x + COUNT.room,
      y: y + 2,
      scale: 1,
      width: 80,
      height: null,
      align: 'start',
      attempts: fixedSize(COUNT.fontSize),
      color: 'ink',
      growsTo: null,
    };
  },

  draw(stack, context) {
    const { papers = [], sizeOf, way } = context;
    const { scale, color, fan } = stack.props;
    const { width, height } = noteSizeIn(stack);
    const paper = { x: 0, y: 0, width, height };
    const items: DrawItem[] = [];
    if (fan === 'open') {
      const inner = { ...stackSize(stack, papers.length), x: 0, y: 0 };
      items.push({
        type: 'path',
        path: roundedPath(grow(inner, ROOM), RADIUS),
        fill: 'sunken',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      });
    } else {
      const lower = papers.slice(1, 1 + MOST_SHEETS);
      const step = (stackThickness * scale) / MOST_SHEETS;
      const sheets = lower.map((each, index): DrawItem => ({
        type: 'path',
        // Only what sticks out, otherwise their lines would show beside the top note.
        path: rectanglePath({ ...paper, y: height + (index - 1) * step, height: 2 * step }),
        fill: `note-${each}`,
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      }));
      items.push(...sheets.reverse());
    }
    if (papers.length === 0) {
      items.push({
        type: 'path',
        path: rectanglePath(paper),
        fill: `note-${color}`,
        stroke: { color: 'ink-soft', width: 2, style: 'dashed' },
        opacity: 0.5,
      });
    }
    const count = context.text('count');
    if (count === null) return items;
    const place = countPlace(stack, sizeOf);
    const { x, y, color: ink } = stackView.textBox(stack, 'count', way, sizeOf);
    return [
      ...items,
      {
        type: 'path',
        path: roundedPath(place, COUNT.height / 2),
        fill: 'raised',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      {
        type: 'text',
        text: count,
        color: ink,
        x: x + (place.width - 2 * COUNT.room - count.layout.width) / 2,
        y,
        scale: 1,
      },
    ];
  },

  hit(stack, point, tolerance, { width, height, sizeOf }) {
    const around = overhangOf(stack);
    const whole = { x: -around, y: -around, width, height };
    const places = [whole, countPlace(stack, sizeOf)];
    return places.some((place) => contains(grow(place, tolerance), point))
      ? { type: 'body' }
      : null;
  },

  opacity: () => 1,
  overhang: overhangOf,

  extent(stack, { width, height, sizeOf }) {
    const around = overhangOf(stack);
    const whole = { x: -around, y: -around, width, height };
    return union([whole, countPlace(stack, sizeOf)]) ?? whole;
  },
};
