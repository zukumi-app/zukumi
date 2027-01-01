import { tokens } from '@zukumi/design';
import type { Point, Rect } from '@zukumi/model';
import type { Size } from './prepare-picture';

const { series, image } = tokens.boardObjects;

/** No side of an object may be shorter. */
const shortest = 1;

/** Size of a new picture in board units: its own, unless it would fill the view. */
export function startSize(shown: Size, view: Size): Size {
  const longest = image.maxShareOfView * Math.min(view.width, view.height);
  const factor = Math.min(1, longest / Math.max(shown.width, shown.height));
  return {
    width: Math.max(shortest, shown.width * factor),
    height: Math.max(shortest, shown.height * factor),
  };
}

/**
 * Places for pictures that become ready one after the other. The first lies around the given point,
 * the others follow in rows.
 */
export function rowsFrom(middle: Point): (size: Size) => Rect {
  let count = 0;
  let left = 0;
  let next: Point = { x: 0, y: 0 };
  let tallest = 0;
  return (size) => {
    if (count === 0) {
      left = middle.x - size.width / 2;
      next = { x: left, y: middle.y - size.height / 2 };
    } else if (count % series.perRow === 0) {
      next = { x: left, y: next.y + tallest + series.gap };
      tallest = 0;
    }
    count += 1;
    const box = { ...next, ...size };
    next = { x: next.x + size.width + series.gap, y: next.y };
    tallest = Math.max(tallest, size.height);
    return box;
  };
}

/** The largest part around the middle that fills a frame, in shares of the picture. */
export function coveringPart(picture: Size, frame: Size): Rect {
  const scale = Math.max(frame.width / picture.width, frame.height / picture.height);
  // Rounding must not make the part larger than the picture, which the server would refuse.
  const width = Math.min(1, frame.width / (picture.width * scale));
  const height = Math.min(1, frame.height / (picture.height * scale));
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}
