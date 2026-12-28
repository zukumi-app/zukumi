import type { Point, Rect } from '@zukumi/model';
import type { PathCommand } from '../kinds/draw-item.ts';
import { form } from './instances.ts';

const SAME_PLACE = 1e-6;
/** Corners in their order, as shares of width and height. */
const RECTANGLE: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const DIAMOND: readonly Point[] = [
  { x: 0.5, y: 0 },
  { x: 1, y: 0.5 },
  { x: 0.5, y: 1 },
  { x: 0, y: 0.5 },
];

export interface SimpleOutline {
  readonly form: 1 | 2 | 3;
  readonly rect: Rect;
  /** Of the corners of a rectangle. */
  readonly radius: number;
}

/** What the shader can draw in one piece, with smooth edges at every zoom. Null for all else. */
export function simpleOutline(path: readonly PathCommand[]): SimpleOutline | null {
  const kinds = path.map(([kind]) => kind).join('');
  const ends = path.flatMap((command) =>
    command[0] === 'Z' ? [] : [{ x: Number(command.at(-2)), y: Number(command.at(-1)) }],
  );
  const [xs, ys] = [ends.map(({ x }) => x), ends.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const rect = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  const [first] = ends;
  if (first === undefined) return null;
  if (kinds === 'MCCCCZ') return { form: form.ellipse, rect, radius: 0 };
  if (kinds === 'MLCLCLCLCZ') return { form: form.rectangle, rect, radius: first.x - x };
  if (kinds !== 'MLLLZ') return null;
  const isAt = (share: number, from: number, length: number, value: number): boolean =>
    Math.abs(from + share * length - value) < SAME_PLACE;
  const matches = (corners: readonly Point[]): boolean =>
    corners.every((corner, index) => {
      const end = ends[index] ?? first;
      return isAt(corner.x, x, rect.width, end.x) && isAt(corner.y, y, rect.height, end.y);
    });
  if (matches(RECTANGLE)) return { form: form.rectangle, rect, radius: 0 };
  return matches(DIAMOND) ? { form: form.diamond, rect, radius: 0 } : null;
}
