import type { Point } from '@zukumi/model';
import { between, distanceBetween, halfWidth, shareAlong, type StrokePoint } from './drawing.ts';

/** Distance from a place to the edge of a line, negative on the line. */
export function distanceToStroke(
  points: readonly StrokePoint[],
  width: number,
  place: Point,
): number {
  return Math.min(
    ...edgesOf(points).map(([start, end]) => {
      const nearest = between(start, end, shareAlong(place, start, end));
      return distanceBetween(place, nearest) - halfWidth(width, nearest.pressure);
    }),
  );
}

/** The pieces of a line. A single dot counts as one without length. */
export function edgesOf(points: readonly StrokePoint[]): (readonly [StrokePoint, StrokePoint])[] {
  const [first] = points;
  if (first !== undefined && points.length === 1) return [[first, first]];
  return points.slice(1).map((point, index) => [points[index] ?? point, point] as const);
}
