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
  /** Lengths of the tips, which need a straight piece of the line. */
  readonly startTip?: number;
  readonly endTip?: number;
  /** Nothing is in its way, so there is nothing to search for. */
  readonly isDirect?: boolean;
  readonly route: 'straight' | 'curved' | 'elbow';
  /**
   * How far a person has moved the middle, 0 without it. With right angles the middle piece moves
   * down or to the right, a curve moves to the right as seen from its start.
   */
  readonly bend?: number;
  /** Where the way has to lead through, from the start to the end. The bend does not count then. */
  readonly points?: readonly Point[];
}
