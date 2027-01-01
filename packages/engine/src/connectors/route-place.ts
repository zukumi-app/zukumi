import type { PathCommand, Rect } from '@zukumi/model';
import { mappedPath } from '../kinds/paths.ts';
import type { RouteInput } from './route-input.ts';

/** A power of two, so that sums and halves are exact. Much finer than the 0.001 of saved places. */
const STEPS_PER_UNIT = 8192;

/**
 * The same connector as seen from its start. Ways of equal length then cost exactly the same wherever
 * the connector lies, and rounding errors of its place do not decide between them.
 */
export function seenFromStart(input: RouteInput): RouteInput {
  const { start, end, startRect = null, endRect = null, obstacles, points = [] } = input;
  const across = (x: number): number => stepped(x - start.x);
  const down = (y: number): number => stepped(y - start.y);
  const seen = ({ x, y, width, height }: Rect): Rect => {
    const [left, top] = [across(x), down(y)];
    // Both edges are rounded, so that objects that touch still do.
    return { x: left, y: top, width: across(x + width) - left, height: down(y + height) - top };
  };
  return {
    ...input,
    start: { x: 0, y: 0 },
    end: { x: across(end.x), y: down(end.y) },
    startRect: startRect === null ? null : seen(startRect),
    endRect: endRect === null ? null : seen(endRect),
    obstacles: obstacles.map(seen),
    points: points.map(({ x, y }) => ({ x: across(x), y: down(y) })),
  };
}

/** Brings a way seen from its start back to the board. It ends exactly where the connector does. */
export function wayToBoard(way: readonly PathCommand[], { start, end }: RouteInput): PathCommand[] {
  const [across, down] = [backTo(start.x, end.x), backTo(start.y, end.y)];
  return mappedPath(way, across, down);
}

function backTo(start: number, end: number): (value: number) => number {
  const atEnd = stepped(end - start);
  return (value) => (value === atEnd && value !== 0 ? end : start + value);
}

function stepped(value: number): number {
  return Math.round(value * STEPS_PER_UNIT) / STEPS_PER_UNIT;
}
