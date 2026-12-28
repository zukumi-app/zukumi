import type { PathCommand } from '@zukumi/model';
import { range } from '../range.ts';

/** Straight pieces of the half circle at an end. Nobody sees more of them in a line this narrow. */
const END_PIECES = 6;

/**
 * The outline of a ribbon: along its left side, back along its right side, with a round end on both.
 * It may cross itself, so it has to be filled by the nonzero rule.
 */
export function outlineOf(points: Float32Array): PathCommand[] {
  const count = points.length / 3;
  const pointAt = (index: number): readonly [number, number, number] => {
    const [x = 0, y = 0, half = 0] = points.subarray(3 * index, 3 * index + 3);
    return [x, y, half];
  };
  const angleAt = (index: number): number => {
    const [x, y] = pointAt(Math.max(0, index - 1));
    const [nextX, nextY] = pointAt(Math.min(count - 1, index + 1));
    return Math.atan2(nextY - y, nextX - x);
  };
  const beside = (index: number, turn: number): [number, number] => {
    const [x, y, half] = pointAt(index);
    const angle = angleAt(index) + turn;
    return [x + Math.cos(angle) * half, y + Math.sin(angle) * half];
  };
  const end = (index: number, turn: number): [number, number][] =>
    range(END_PIECES - 1).map((piece) =>
      beside(index, turn + (Math.PI * (piece + 1)) / END_PIECES),
    );

  const indices = range(count).map((index) => index);
  const [first, ...others] = [
    ...indices.map((index) => beside(index, -Math.PI / 2)),
    ...end(count - 1, -Math.PI / 2),
    ...indices.toReversed().map((index) => beside(index, Math.PI / 2)),
    ...end(0, Math.PI / 2),
  ];
  if (first === undefined) return [];
  return [['M', ...first], ...others.map((point) => ['L', ...point] as const), ['Z']];
}
