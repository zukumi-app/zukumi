import { halfWidth, type StrokePoint } from './drawing.ts';

/** Three numbers for each point: x, y and half of the width there. */
export function ribbonOf(points: readonly StrokePoint[], width: number): Float32Array {
  return Float32Array.from(
    points.flatMap(({ x, y, pressure }) => [x, y, halfWidth(width, pressure)]),
  );
}
