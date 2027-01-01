import { sides, type Point, type Side } from '@zukumi/model';
import { clamp } from '../geometry.ts';

export const CORNER_RADIUS = 10;

export const steps: Readonly<Record<Side, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** The sides go around clockwise. */
export function opposite(heading: number): number {
  return (heading + 2) % sides.length;
}

export function between(a: Point, b: Point, share = 0.5): Point {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

export function moved(point: Point, by: Point): Point {
  return { x: point.x + by.x, y: point.y + by.y };
}

export function towards(from: Point, to: Point, length: number): Point {
  const distance = distanceBetween(from, to);
  if (distance === 0) return from;
  const share = length / distance;
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

export function moveOut(point: Point, side: Side, by: number): Point {
  return { x: point.x + steps[side].x * by, y: point.y + steps[side].y * by };
}

export function lengthAlong(side: Side, from: Point, to: Point): number {
  return (to.x - from.x) * steps[side].x + (to.y - from.y) * steps[side].y;
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const squared = x ** 2 + y ** 2;
  const share = squared === 0 ? 0 : ((point.x - a.x) * x + (point.y - a.y) * y) / squared;
  const nearest = clamp(share, 0, 1);
  return distanceBetween(point, { x: a.x + x * nearest, y: a.y + y * nearest });
}

export function pairsOf(points: readonly Point[]): (readonly [Point, Point])[] {
  return points.slice(1).map((point, index) => [points[index] ?? point, point] as const);
}
