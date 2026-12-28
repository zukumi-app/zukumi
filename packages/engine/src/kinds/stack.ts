import { kinds, stackThickness, type ObjectOf, type Rect } from '@zukumi/model';
import { contains, grow, type Size, union } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import type { DrawContext, KindView, SizeOf, TextPlace } from './kind-view.ts';
import { rectanglePath, roundedPath } from './paths.ts';

type Stack = ObjectOf<'stack'>;
type Papers = NonNullable<DrawContext['papers']>;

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
  return Array.from({ length: count }, (...[, index]) => (count - 1 - index) * step);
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

/** Below the notes of an open stack. */
function ground(stack: Stack, count: number): DrawItem {
  const inner = { ...stackSize(stack, count), x: 0, y: 0 };
  return {
    type: 'path',
    path: roundedPath(grow(inner, ROOM), RADIUS),
    fill: 'sunken',
    stroke: { color: 'frame-line', width: 1, style: 'solid' },
  };
}

/** What sticks out of the lower notes, otherwise their lines would show beside the top note. */
function lowerSheets(stack: Stack, papers: Papers): DrawItem[] {
  const { width, height } = noteSizeIn(stack);
  const step = (stackThickness * stack.props.scale) / MOST_SHEETS;
  return papers
    .slice(1, 1 + MOST_SHEETS)
    .map((color, index): DrawItem => ({
      type: 'path',
      path: rectanglePath({ x: 0, y: height + (index - 1) * step, width, height: 2 * step }),
      fill: `note-${color}`,
      stroke: { color: 'frame-line', width: 1, style: 'solid' },
    }))
    .reverse();
}

function emptyPlace(paper: Rect, color: Stack['props']['color']): DrawItem {
  return {
    type: 'path',
    path: rectanglePath(paper),
    fill: `note-${color}`,
    stroke: { color: 'ink-soft', width: 2, style: 'dashed' },
    opacity: 0.5,
  };
}

function countItems(
  count: LaidOutText,
  { place, text }: { readonly place: Rect; readonly text: TextPlace },
): DrawItem[] {
  return [
    {
      type: 'path',
      path: roundedPath(place, COUNT.height / 2),
      fill: 'raised',
      stroke: { color: 'frame-line', width: 1, style: 'solid' },
    },
    {
      type: 'text',
      text: count,
      color: text.color,
      x: text.x + (place.width - 2 * COUNT.room - count.layout.width) / 2,
      y: text.y,
      scale: 1,
    },
  ];
}

export const stackView: KindView<'stack'> = {
  captions: (...[, { count }]) => ({ count: String(count) }),

  textBox(stack, ...[, , { sizeOf }]) {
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
    const paper = { x: 0, y: 0, ...noteSizeIn(stack) };
    const sheets =
      stack.props.fan === 'open' ? [ground(stack, papers.length)] : lowerSheets(stack, papers);
    const count = context.text('count');
    return [
      ...sheets,
      ...(papers.length === 0 ? [emptyPlace(paper, stack.props.color)] : []),
      ...(count === null
        ? []
        : countItems(count, {
            place: countPlace(stack, sizeOf),
            text: stackView.textBox(stack, 'count', way, { sizeOf }),
          })),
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
