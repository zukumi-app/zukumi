import type { Point, Rect } from '@zukumi/model';
import type { Size } from '~/selection/bar-place';
import { closeTo, leastCovered } from '~/selection/bar-placing';

const gap = 12;
/** Leaves room for connection points and handles around the object. */
const distance = 36;

/** At most, with buttons for fingers. */
const buttonsHeight = 56;

/** The object together with the buttons below it, for everything that must not cover them. */
export function withButtonsBelow(object: Rect): Rect {
  return { ...object, height: object.height + distance + buttonsHeight };
}

/** What the buttons must not cover, and the bar of the object, which they may if nothing else helps. */
interface Bars {
  readonly obstacles: readonly Rect[];
  readonly ownBar?: Rect | null;
}

/**
 * Below the object, or within its lower edge if there is no room. The upper side has its own bar.
 * Where bars leave neither free, the buttons stand right above or below one of them, as near to
 * the lower edge as possible. They stand above the bar of the object and below all other bars, so
 * where something has to be covered, it is the bar of the object.
 */
export function placeBelow(
  object: Rect,
  buttons: Size,
  canvas: Size,
  { obstacles, ownBar = null }: Bars,
): Point {
  const lesser = ownBar === null ? [] : [ownBar];
  const last = canvas.width - buttons.width - gap;
  const middle = Math.max(gap, Math.min(object.x + (object.width - buttons.width) / 2, last));
  const bottom = object.y + object.height;
  const below = bottom + distance;
  const within = Math.max(gap, Math.min(bottom, canvas.height) - buttons.height - gap);
  const hasRoomBelow = below + buttons.height <= canvas.height - gap;
  const beside = [gap, last].filter(
    (x) => x < object.x + object.width && object.x < x + buttons.width,
  );
  const usual = (x: number): [Point, ...Point[]] =>
    hasRoomBelow
      ? [
          { x, y: below },
          { x, y: within },
        ]
      : [{ x, y: within }];
  const close = [middle, ...beside].flatMap((x) => {
    const inColumn = [...obstacles, ...lesser].filter(
      (bar) => bar.x < x + buttons.width && x < bar.x + bar.width,
    );
    return closeTo(inColumn, x, buttons, canvas).toSorted(
      (a, b) => Math.abs(a.y - within) - Math.abs(b.y - within),
    );
  });
  const places: [Point, ...Point[]] = [...usual(middle), ...beside.flatMap(usual), ...close];
  return leastCovered(places, buttons, obstacles, lesser);
}
