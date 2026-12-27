import type { Point } from '@zukumi/model';

const shortest = 48;
const still = 8;

/** What a finger or the mouse wants on a slide. A tap goes on, like a click in other programs. */
export function swipeOf(from: Point, to: Point): 1 | -1 | null {
  const across = to.x - from.x;
  const along = Math.abs(to.y - from.y);
  if (Math.abs(across) <= still && along <= still) return 1;
  if (Math.abs(across) < shortest || Math.abs(across) < 2 * along) return null;
  return across < 0 ? 1 : -1;
}
