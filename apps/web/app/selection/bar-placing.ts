import type { Point, Rect } from '@zukumi/model';
import { unionOf } from './move';
import {
  type Size,
  gap,
  roomAround,
  mostHeight,
  type BarPlace,
  type BarRoom,
  type LineRoom,
  isWithin,
  overlaps,
} from './bar-place';

/** Enough to tell two bars apart where there is no room for more. */
const leastGap = 4;

/** A hand is never quite still between two clicks. */
const tremor = 4;

/** Where an object may say what it is, below its upper edge. */
const title = 48;

/** Half of a handle and a little room beside it. */
const handle = 12;

/**
 * Widest a bar may get to fit beside others that leave no room above or below them, such as an
 * upright toolbar in a low window. Where that would take most of its width, it keeps the whole canvas.
 */
export function widthForBar(canvas: Size, obstacles: readonly Rect[]): number {
  const needed = mostHeight + 2 * gap;
  const upright = obstacles.filter(
    ({ y, height }) => y < needed && canvas.height - y - height < needed,
  );
  const isLeft = ({ x, width }: Rect): boolean => x + width / 2 < canvas.width / 2;
  const from = Math.max(0, ...upright.filter(isLeft).map(({ x, width }) => x + width));
  const to = Math.min(canvas.width, ...upright.filter((rect) => !isLeft(rect)).map(({ x }) => x));
  const isEnough = to - from > canvas.width / 2;
  return (isEnough ? to - from : canvas.width) - 2 * gap;
}

interface Situation {
  /** Where the bar stands now, null if it is new. */
  readonly before?: BarPlace['side'] | null;
  /** How far buttons or plates go beyond the usual room below the selection. */
  readonly reach?: number;
  /**
   * The selected objects one by one. A bar that has to stand on the selection goes between them, or
   * where it covers least of them. Only asked for then.
   */
  readonly parts?: () => readonly Rect[];
  /** Somebody writes in the selection, where the text matters more than the bars around it. */
  readonly isWriting?: boolean;
}

/**
 * Place of the bar next to the selection: above it, else below. A bar that stands below already
 * stays there as long as there is room. Where something else is in the way it moves aside. Only
 * without room on both sides it covers the selection. It stays inside the canvas. As long as there
 * is room, it covers neither other bars nor the point that was clicked. On the lowest pages other
 * bars come first, so that the bar has to leave the second click to the board itself.
 */
export function placeBar(
  selection: Rect,
  bar: Size,
  room: BarRoom,
  situation: Situation = {},
): BarPlace {
  const { before = null, reach = 0 } = situation;
  const x = clamp(
    selection.x + selection.width / 2 - bar.width / 2,
    gap,
    room.canvas.width - bar.width - gap,
  );
  const aside = placesAside(selection, x, bar, room);
  const above = { y: selection.y - bar.height - roomAround, side: 'above' } as const;
  const below = { y: selection.y + selection.height + reach + roomAround, side: 'below' } as const;
  const sides = before === 'below' ? [below, above] : [above, below];
  const further = [placesHigher(x, above.y, bar, room), placesLower(x, below.y, room)];
  const place = [
    ...sides.map((side) => ({ x, ...side })),
    ...sides.flatMap((side) => aside.map((other) => ({ x: other, ...side }))),
    // Further away than usual, but still nearer than the edge of the canvas.
    ...(before === 'below' ? further.toReversed() : further).flat(),
  ].find((each) => isFree(each, bar, room));
  return (
    place ?? { ...placeOnSelection(selection, bar, room, { ...situation, x, aside }), side: 'over' }
  );
}

function placesHigher(
  x: number,
  usual: number,
  bar: Size,
  { obstacles }: BarRoom,
): readonly BarPlace[] {
  return obstacles
    .map(({ y }) => ({ x, y: y - gap - bar.height, side: 'above' as const }))
    .filter(({ y }) => y < usual)
    .toSorted((a, b) => b.y - a.y);
}

function placesLower(x: number, usual: number, { obstacles }: BarRoom): readonly BarPlace[] {
  return obstacles
    .map(({ y, height }) => ({ x, y: y + height + gap, side: 'below' as const }))
    .filter(({ y }) => y > usual)
    .toSorted((a, b) => a.y - b.y);
}

/** Whether the bar keeps its distance there from everything else. */
function isFree(
  { x, y }: Point,
  bar: Size,
  { canvas, obstacles, clicked = null }: BarRoom,
): boolean {
  const place = { x, y, ...bar };
  return (
    y >= gap &&
    y + bar.height <= canvas.height - gap &&
    !obstacles.some((obstacle) => overlaps(place, obstacle)) &&
    !covers(place, clicked)
  );
}

/** At the upper edge, or just below the click if the bar would cover it there. */
function highestAt(x: number, bar: Size, clicked: Point | null): number {
  const isInTheWay = clicked !== null && covers({ x, y: gap, ...bar }, clicked);
  return isInTheWay ? clicked.y + gap : gap;
}

interface OnSelection extends Situation {
  readonly x: number;
  readonly aside: readonly number[];
}

function placeOnSelection(
  selection: Rect,
  bar: Size,
  room: BarRoom,
  { x, aside, reach = 0, parts = () => [], isWriting = false }: OnSelection,
): Point {
  const { canvas, obstacles, clicked = null } = room;
  const highest = highestAt(x, bar, clicked);
  const all = parts();
  // A single one is the selection itself, which has its own places.
  const objects = all.length > 1 ? all : [];
  const between = objects.flatMap(({ y, height }) => [y + height + gap, y - gap - bar.height]);
  const columns = [x, ...aside];
  const [first, ...others] = columns
    .flatMap((column) =>
      placesOver(selection, { x: column, y: highest, ...bar }, room, { reach, between }).map(
        (y) => ({ x: column, y }),
      ),
    )
    .filter((place) => isFree(place, bar, room));
  if (first !== undefined) return leastCovered([first, ...others], bar, objects);
  // Better on the selection itself than below something that hides the bar.
  const anywhere = columns
    .flatMap((column) => obstacles.map(({ y, height }) => ({ x: column, y: y + height + gap })))
    .find((place) => isFree(place, bar, room));
  const closer = isWriting ? [] : closeTo(obstacles, x, bar, canvas);
  return anywhere ?? leastCovered([{ x, y: highest }, ...closer], bar, obstacles);
}

/** Closer to each obstacle than usual, for pages too low for the usual distance. */
export function closeTo(
  obstacles: readonly Rect[],
  x: number,
  bar: Size,
  canvas: Size,
): readonly Point[] {
  return obstacles
    .flatMap(({ y, height }) => [y + height + leastGap, y - leastGap - bar.height])
    .map((y) => ({ x, y: clamp(y, leastGap, canvas.height - bar.height - leastGap) }));
}

/** The first of equally good ones. The lesser obstacles only decide between places equal otherwise. */
export function leastCovered(
  places: readonly [Point, ...Point[]],
  bar: Size,
  obstacles: readonly Rect[],
  lesser: readonly Rect[] = [],
): Point {
  const covered = (place: Point, by: readonly Rect[]): number =>
    by.reduce((sum, obstacle) => sum + sharedArea({ ...place, ...bar }, obstacle), 0);
  return places.reduce((best, place) => {
    const more = covered(place, obstacles) - covered(best, obstacles);
    const isBetter = more === 0 ? covered(place, lesser) < covered(best, lesser) : more < 0;
    return isBetter ? place : best;
  });
}

function sharedArea(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return Math.max(0, width) * Math.max(0, height);
}

/** Next to each obstacle, but still at the selection. The one nearest to the usual place first. */
function placesAside(
  selection: Rect,
  usual: number,
  bar: Size,
  { canvas, obstacles }: BarRoom,
): readonly number[] {
  return obstacles
    .flatMap(({ x, width }) => [x - gap - bar.width, x + width + gap])
    .filter((x) => x >= gap && x + bar.width <= canvas.width - gap)
    .filter((x) => x < selection.x + selection.width && selection.x < x + bar.width)
    .toSorted((a, b) => Math.abs(a - usual) - Math.abs(b - usual));
}

/**
 * Heights at which the bar covers neither the title nor handles, points and buttons around the
 * selection: at the edges of the canvas, else just inside of the selection, else at the given ones.
 */
function placesOver(
  selection: Rect,
  bar: Rect,
  { canvas, obstacles }: BarRoom,
  { reach, between }: { readonly reach: number; readonly between: readonly number[] },
): readonly number[] {
  const bottom = selection.y + selection.height;
  const middle = selection.y + selection.height / 2;
  const whole = { x: selection.x - roomAround, width: selection.width + 2 * roomAround };
  const side = { y: middle - roomAround, width: roomAround + handle, height: 2 * roomAround };
  const kept: readonly Rect[] = [
    { ...whole, y: selection.y - roomAround, height: roomAround + title },
    { ...whole, y: bottom - handle, height: handle + roomAround + reach },
    { ...side, x: whole.x },
    { ...side, x: selection.x + selection.width - handle },
  ];
  // Above whatever stands at the lower edge there.
  const lowest = Math.min(
    canvas.height,
    ...obstacles
      .filter(({ x, width }) => x < bar.x + bar.width + gap && bar.x < x + width + gap)
      .filter(({ y }) => y > canvas.height / 2)
      .map(({ y }) => y),
  );
  return [
    bar.y,
    lowest - gap - bar.height,
    bottom - 2 * handle - bar.height,
    selection.y + title + handle,
    ...between,
  ].filter((y) => !kept.some((rect) => isWithin({ ...bar, y }, rect)));
}

function covers({ x, y, width, height }: Rect, point: Point | null): boolean {
  const reach = { x: x - tremor, y: y - tremor };
  const size = { width: width + 2 * tremor, height: height + 2 * tremor };
  return point !== null && contains({ ...reach, ...size }, point);
}

/** The selection together with what plates at its lower edge need beyond the usual room below it. */
export function withPlatesBelow(selection: Rect, reach: number): Rect {
  return { ...selection, height: selection.height + Math.max(0, reach + gap - roomAround) };
}

/**
 * Place of the bar outside a line, on the side its middle is closer to. Without room there it stands
 * next to the middle, or else above or below everything, but never on an end or the clicked point.
 */
export function placeBarAtLine(
  { middle, outline, ends, isUpright }: LineRoom,
  bar: Size,
  room: BarRoom,
): Point {
  const { canvas, obstacles } = room;
  const center = { x: middle.x + middle.width / 2, y: middle.y + middle.height / 2 };
  // Around a line within a frame there is nothing but the frame.
  const objects = ends.filter((end) => !contains(end, center));
  const around = unionOf([middle, ...objects]) ?? middle;
  const x = clamp(center.x - bar.width / 2, gap, canvas.width - bar.width - gap);
  const y = center.y - bar.height / 2;
  const across = (rect: Rect): readonly Point[] => [
    { x, y: rect.y - bar.height - gap },
    { x, y: rect.y + rect.height + gap },
  ];
  const beside = (rect: Rect): readonly Point[] => [
    { x: rect.x + rect.width + gap, y },
    { x: rect.x - bar.width - gap, y },
  ];
  const isFirstCloser = isUpright
    ? outline.x + outline.width - center.x <= center.x - outline.x
    : center.y - outline.y <= outline.y + outline.height - center.y;
  const outside = isUpright ? beside(outline) : across(outline);
  const candidates = [
    ...(isFirstCloser ? outside : outside.toReversed()),
    // Where the line itself does not run.
    ...(isUpright
      ? [...beside(middle), ...across(middle)]
      : [...across(middle), ...beside(middle)]),
    ...across(around),
  ];
  const besideAll = { ...room, obstacles: [...objects, ...obstacles] };
  const place = candidates.find(
    (each) =>
      each.x >= gap && each.x + bar.width <= canvas.width - gap && isFree(each, bar, besideAll),
  );
  return place ?? placeBar(middle, bar, room);
}

function contains(rect: Rect, { x, y }: Point): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.max(lowest, Math.min(value, highest));
}
