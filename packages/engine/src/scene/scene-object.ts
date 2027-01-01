import {
  cornersOf,
  roomForName,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
  type RichText,
  type TurnedRect,
} from '@zukumi/model';
import { contains, type Matrix, type Size, untransformed } from '../geometry.ts';
import type { Crossing } from '../connectors/crossings.ts';
import type { DrawGroup, LaidOutText } from '../kinds/draw-item.ts';
import { canConnect } from '../kinds/connecting.ts';
import { holdsAnything } from '../kinds/holding.ts';
import type { SizeOf, Way } from '../kinds/kind-view.ts';
import type { LaterFace, SplitWord, TextMeasure } from '../text/index.ts';

export interface TextTools {
  readonly measure: TextMeasure;
  readonly splitWord: SplitWord;
  /** Told whenever a text needs a face whose font may not be there yet. */
  readonly onLaterFace?: (face: LaterFace) => void;
}

export interface KnownText {
  /** What it was laid out for. As long as both are the same, the text is as well. */
  readonly object: BoardObject;
  readonly titleScale: number;
  readonly key: string;
  readonly laidOut: LaidOutText;
}

/** One object with everything derived from it. */
export interface SceneObject {
  readonly object: BoardObject;
  /** Smallest upright rectangle around it on the board. */
  readonly rect: Rect;
  /** The same around everything that is drawn, like a title next to the object. */
  readonly extent: Rect;
  /** Its place before turning, and its angle. */
  readonly box: TurnedRect;
  /** From its own coordinates to those of the board. */
  readonly matrix: Matrix;
  readonly way: Way;
  /** Where the drawing jumps over other connectors. */
  crossings: readonly Crossing[];
  readonly texts: Map<string, KnownText>;
  /** Null until it is needed. */
  group: DrawGroup | null;
  /** Whether the group contains all texts already. */
  isLaidOut: boolean;
  /** Place among all layers, as long as nobody changes the order. */
  layer: number;
}

export type Connector = ObjectOf<'connector'>;

export const NO_WAY: Way = [];
export const NO_CROSSINGS: readonly Crossing[] = [];
export const NO_SIZE: Size = { width: 0, height: 0 };
export const NOTHING_LAID_OUT: SizeOf = () => NO_SIZE;
export const ON_THE_BOARD: Matrix = [1, 0, 0, 1, 0, 0];

export interface WritingText {
  readonly object: Id;
  readonly field: string;
  readonly content: RichText;
  /** Nobody has typed yet. */
  readonly isWaiting?: boolean;
}

/** The last one of the entries that lies around a point, no matter what is on it or in it. */
export function topmostAround(point: Point, entries: readonly SceneObject[]): SceneObject | null {
  const found = entries.findLast(({ object, box, matrix }) => {
    const corner = { x: box.x - object.props.x, y: box.y - object.props.y };
    const { width, height } = box;
    return contains({ ...corner, width, height }, untransformed(matrix, point));
  });
  return found ?? null;
}

/** Both ends of a connector that are at an object. Nothing else has any. */
export function targetsOf(object: BoardObject | undefined): Id[] {
  if (object?.kind !== 'connector') return [];
  const { start, end } = object.props;
  return [start.object, end.object].filter((target) => target !== null);
}

/** Connectors run through frames and lanes, because what they connect lies within. */
export function isObstacle(object: BoardObject): boolean {
  return !holdsAnything(object) && canConnect(object);
}

export function obstacleRect(entry: SceneObject | undefined): Rect | null {
  return entry !== undefined && isObstacle(entry.object) ? rectWithName(entry) : null;
}

/** What connectors run around, with the name of a person below their circle. */
export function rectWithName({ object, rect }: SceneObject): Rect {
  const below = roomForName(object.kind);
  return below === 0 ? rect : { ...rect, height: rect.height + below };
}

/** As large as it is drawn right now, before turning, but with its own corner at another place. */
export function shownRect({ object: { props }, box }: SceneObject, corner: Point): Rect {
  const { width, height } = box;
  return { x: corner.x + box.x - props.x, y: corner.y + box.y - props.y, width, height };
}

export function matrixOf(box: TurnedRect): Matrix {
  if (box.rotation === 0) return [1, 0, 0, 1, box.x, box.y];
  const angle = (box.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [{ x, y }] = cornersOf(box);
  return [cos, sin, -sin, cos, x, y];
}
