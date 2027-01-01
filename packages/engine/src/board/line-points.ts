import {
  changedObject,
  linePointsAt,
  linePointsFrom,
  objectRect,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { SceneView } from '../scene/open-scene.ts';
import type { Scene } from '../scene/scene.ts';
import { shownRect } from '../scene/scene-object.ts';
import { linePointOf, type LinePointGrip } from '../tools/tool.ts';
import { placeOf } from './marks.ts';

type Connector = ObjectOf<'connector'>;
type Way = Pick<Connector['props'], 'points' | 'bend'>;

export interface ChosenPoint {
  readonly object: Id;
  /** Its number, from the start. */
  readonly point: number;
}

interface Lead {
  readonly grip: LinePointGrip;
  readonly by: Point;
  /** This close to where the line runs without the point, the point goes. */
  readonly reach: number;
}

/** Where the points of a connector lie. */
export function placesOnLine(connector: Connector, scene: SceneView): Point[] {
  return linePointsAt(connector, ...lookupIn(scene));
}

/** Leads the way of a connector through these places. */
export function wayThrough(connector: Connector, places: readonly Point[], scene: SceneView): Way {
  return { points: linePointsFrom(connector, places, ...lookupIn(scene)), bend: 0 };
}

/** The points stay where they are while the ends of their connector change. */
export function keptPoints(
  connector: BoardObject,
  ends: Partial<Pick<Connector['props'], 'start' | 'end'>>,
  scene: SceneView,
): Partial<Way> {
  if (connector.kind !== 'connector' || connector.props.points.length === 0) return {};
  return wayThrough(changedObject(connector, ends), placesOnLine(connector, scene), scene);
}

/**
 * The way once a point has been moved, or a new one taken out of the line. The number of the point is
 * null if it is not needed any more. Null if nothing can be moved there.
 */
export function pointLed(
  connector: Connector,
  { grip, by, reach }: Lead,
  scene: Scene,
): { readonly way: Partial<Way>; readonly point: number | null } | null {
  const line = scene.lineGripsOf(connector);
  const { index, isNew } = linePointOf(grip);
  const taken = (isNew ? line?.gaps : line?.points)?.[index];
  if (line === null || taken === undefined) return null;
  const others = isNew ? line.points : line.points.filter((_place, each) => each !== index);
  const without = changedObject(connector, wayThrough(connector, others, scene));
  const wanted = { x: taken.x + by.x, y: taken.y + by.y };
  const place = levelled(wanted, besidesOf(connector, others, index, scene), reach);
  if (scene.isNeedless(without, index, place, reach)) {
    const { points, bend } = without.props;
    return { way: isNew ? {} : { points, bend }, point: null };
  }
  const places = others.toSpliced(index, 0, place);
  return { way: wayThrough(connector, places, scene), point: index };
}

/**
 * What comes before and after a point: others, or the ends of the line. Only a line with right angles
 * has to be level with them, because it would show the smallest difference as a step.
 */
function besidesOf(
  { id, props: { route } }: Connector,
  others: readonly Point[],
  index: number,
  scene: Scene,
): readonly Point[] {
  if (route !== 'elbow') return [];
  const way = scene.get(id)?.way ?? [];
  return [others[index - 1] ?? placeOf(way[0]), others[index] ?? placeOf(way.at(-1))];
}

function levelled({ x, y }: Point, besides: readonly Point[], reach: number): Point {
  const near = (own: number, all: readonly number[]): number =>
    all.find((each) => Math.abs(each - own) <= reach) ?? own;
  return {
    x: near(
      x,
      besides.map((each) => each.x),
    ),
    y: near(
      y,
      besides.map((each) => each.y),
    ),
  };
}

function lookupIn(
  scene: SceneView,
): [get: (id: Id) => BoardObject | undefined, rectOf: (target: BoardObject) => Rect] {
  const get = (id: Id): BoardObject | undefined => scene.get(id)?.object;
  return [
    get,
    (target) => {
      const entry = scene.get(target.id);
      return entry === undefined ? objectRect(target, get) : shownRect(entry, target.props);
    },
  ];
}
