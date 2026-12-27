import type { Point, Rect } from '@zukumi/model';
import { unionOf } from './move';

export interface Size {
  readonly width: number;
  readonly height: number;
}

const gap = 12;
/** Enough to tell two bars apart where there is no room for more. */
const leastGap = 4;
/** Room for handles, connection points and the names of others, who stand above what they chose. */
const roomAround = 36;

/** A hand is never quite still between two clicks. */
const tremor = 4;

/** The highest bar, with buttons for fingers. */
const mostHeight = 56;
/** What a new object needs above itself, so that its bar covers nothing of it. */
export const roomForBar = gap + mostHeight + roomAround;

/** Where an object may say what it is, below its upper edge. */
const title = 48;
/** Half of a handle and a little room beside it. */
const handle = 12;

export interface BarPlace extends Point {
  /** `over`: the selection fills the canvas, so that the bar has to cover something of it. */
  readonly side: 'above' | 'below' | 'over';
}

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
  canvas: Size,
  obstacles: readonly Rect[],
  clicked: Point | null = null,
  { before = null, reach = 0, parts = () => [], isWriting = false }: Situation = {},
): BarPlace {
  const x = clamp(
    selection.x + selection.width / 2 - bar.width / 2,
    gap,
    canvas.width - bar.width - gap,
  );
  const aside = placesAside(selection, x, bar, canvas, obstacles);
  const isFree = ({ x, y }: Point): boolean =>
    y >= gap &&
    y + bar.height <= canvas.height - gap &&
    !obstacles.some((obstacle) => overlaps({ x, y, ...bar }, obstacle)) &&
    !covers({ x, y, ...bar }, clicked);
  const above = { y: selection.y - bar.height - roomAround, side: 'above' } as const;
  const below = { y: selection.y + selection.height + reach + roomAround, side: 'below' } as const;
  const sides = before === 'below' ? [below, above] : [above, below];
  const beside = [
    ...sides.map((side) => ({ x, ...side })),
    ...sides.flatMap((side) => aside.map((x) => ({ x, ...side }))),
  ].find(isFree);
  if (beside !== undefined) return beside;
  const isInTheWay = clicked !== null && covers({ x, y: gap, ...bar }, clicked);
  const highest = isInTheWay ? clicked.y + gap : gap;
  const all = parts();
  // A single one is the selection itself, which has its own places.
  const objects = all.length > 1 ? all : [];
  const between = objects.flatMap(({ y, height }) => [y + height + gap, y - gap - bar.height]);
  const [first, ...others] = [x, ...aside]
    .flatMap((x) =>
      placesOver(selection, { x, y: highest, ...bar }, canvas, obstacles, reach, between).map(
        (y) => ({ x, y }),
      ),
    )
    .filter(isFree);
  const over = first === undefined ? undefined : leastCovered([first, ...others], bar, objects);
  // Better on the selection itself than below something that hides the bar.
  const anywhere = [x, ...aside]
    .flatMap((x) => obstacles.map(({ y, height }) => ({ x, y: y + height + gap })))
    .find(isFree);
  const usual = { x, y: highest };
  const closer = isWriting ? [] : closeTo(obstacles, x, bar, canvas);
  return {
    ...(over ?? anywhere ?? leastCovered([usual, ...closer], bar, obstacles)),
    side: 'over',
  };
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
  canvas: Size,
  obstacles: readonly Rect[],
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
  canvas: Size,
  obstacles: readonly Rect[],
  reach: number,
  between: readonly number[],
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
  ].filter((y) => !kept.some((rect) => intersects({ ...bar, y }, rect)));
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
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

/** Whether anything of the selection is to be seen. Without it the bar would refer to nothing. */
export function isWithin({ x, y, width, height }: Rect, shown: Rect): boolean {
  return (
    x < shown.x + shown.width &&
    y < shown.y + shown.height &&
    x + width > shown.x &&
    y + height > shown.y
  );
}

/** What lies around a selected line, on the canvas. */
export interface LineRoom {
  /** Its middle, as large as the label. */
  readonly middle: Rect;
  /** The objects it connects, or the places where it ends without one. */
  readonly ends: readonly Rect[];
  /** Runs from top to bottom rather than from side to side. */
  readonly isUpright: boolean;
}

/**
 * Place of the bar next to the middle of a line. Where it would cover one of its ends or the clicked
 * point there, it stands above or below all of them.
 */
export function placeBarAtLine(
  { middle, ends, isUpright }: LineRoom,
  bar: Size,
  canvas: Size,
  obstacles: readonly Rect[],
  clicked: Point | null = null,
): Point {
  const center = { x: middle.x + middle.width / 2, y: middle.y + middle.height / 2 };
  // Around a line within a frame there is nothing but the frame.
  const objects = ends.filter((end) => !contains(end, center));
  const around = unionOf([middle, ...objects]) ?? middle;
  const x = clamp(center.x - bar.width / 2, gap, canvas.width - bar.width - gap);
  const y = center.y - bar.height / 2;
  const across = [
    { x, y: middle.y - bar.height - gap },
    { x, y: middle.y + middle.height + gap },
  ];
  const beside = [
    { x: middle.x + middle.width + gap, y },
    { x: middle.x - bar.width - gap, y },
  ];
  const candidates = [
    // Where the line itself does not run.
    ...(isUpright ? [...beside, ...across] : [...across, ...beside]),
    { x, y: around.y - bar.height - gap },
    { x, y: around.y + around.height + gap },
  ];
  const isFree = (place: Point): boolean =>
    place.x >= gap &&
    place.y >= gap &&
    place.x + bar.width <= canvas.width - gap &&
    place.y + bar.height <= canvas.height - gap &&
    ![...objects, ...obstacles].some((rect) => overlaps({ ...place, ...bar }, rect)) &&
    !covers({ ...place, ...bar }, clicked);
  return candidates.find(isFree) ?? placeBar(middle, bar, canvas, obstacles, clicked);
}

function contains(rect: Rect, { x, y }: Point): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/** Whether there is less than the usual distance between them. */
export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.max(lowest, Math.min(value, highest));
}
