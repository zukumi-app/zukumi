import type { Point, Rect, Side } from '@zukumi/model';

export interface RouteInput {
  readonly start: Point;
  /** Side of the object where the connector leaves, null for a free end. */
  readonly startSide: Side | null;
  readonly end: Point;
  readonly endSide: Side | null;
  /** Around the objects at both ends, which it does not run through either. */
  readonly startRect?: Rect | null;
  readonly endRect?: Rect | null;
  /** Only a connector with right angles avoids them. */
  readonly obstacles: readonly Rect[];
  readonly route: 'straight' | 'curved' | 'elbow';
  /**
   * How far a person has moved the middle, 0 without it. With right angles the middle piece moves
   * down or to the right, a curve moves to the right as seen from its start.
   */
  readonly bend?: number;
}
