import type { Id, Point, Rect } from '@zukumi/model';

export interface LastCopy {
  readonly original: Id;
  readonly copy: Id;
}

/** Copies stay in reach and do not hide the original. */
const beside: Point = { x: 20, y: 20 };

/**
 * How far the next copy lies from its original. Whoever has moved the last copy and copies it again
 * wants the same distance once more.
 */
export function nextOffset(
  last: LastCopy | null,
  selected: readonly Id[],
  boundsOf: (id: Id) => Rect | null,
): Point {
  if (last === null || !selected.includes(last.copy)) return beside;
  const [from, to] = [boundsOf(last.original), boundsOf(last.copy)];
  if (from === null || to === null) return beside;
  const by = { x: to.x - from.x, y: to.y - from.y };
  // Lying exactly over each other, the copies could not be told apart.
  return by.x === 0 && by.y === 0 ? beside : by;
}

/** Moves on until the copy no longer lies exactly over something, as if nothing had happened. */
export function besideOthers(copy: Rect, by: Point, others: readonly Rect[]): Point {
  const isHidden = others.some(
    ({ x, y, width, height }) =>
      Math.abs(x - copy.x - by.x) < 1 &&
      Math.abs(y - copy.y - by.y) < 1 &&
      Math.abs(width - copy.width) < 1 &&
      Math.abs(height - copy.height) < 1,
  );
  if (!isHidden) return by;
  return besideOthers(copy, { x: by.x + beside.x, y: by.y + beside.y }, others);
}
