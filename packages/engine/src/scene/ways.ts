import {
  connectorEndsAt,
  linePointsAt,
  movedBy,
  objectRect,
  rectBetween,
  type BoardObject,
  type Contact,
  type Id,
  type Point,
  type Rect,
} from '@zukumi/model';
import { RouteKeeper } from '../connectors/route-keeper.ts';
import { distanceToRoute, gripsOnLine, isSearched, routeConnector } from '../connectors/route.ts';
import { distanceToSegment } from '../connectors/route-geometry.ts';
import type { LineGrips } from '../connectors/route-points.ts';
import type { RouteInput } from '../connectors/route-input.ts';
import { lengthOfTip } from '../connectors/tips.ts';
import { grow, intersects, moved } from '../geometry.ts';
import type { Way } from '../kinds/kind-view.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import type { LineCrossings } from './line-crossings.ts';
import { Obstacles } from './obstacles.ts';
import {
  type SceneObject,
  type Connector,
  targetsOf,
  isObstacle,
  obstacleRect,
  rectWithName,
  shownRect,
} from './scene-object.ts';
import type { SceneHost } from './scene-host.ts';

type EndName = 'start' | 'end';

/** Obstacles further away from a connector do not change its way. */
const OBSTACLE_REACH = 200;
const NOWHERE: Point = { x: 0, y: 0 };

/** The connectors of a scene and the ways they take around everything else. */
export class SceneWays {
  readonly #connectors = new Set<Id>();
  readonly #routes = new RouteKeeper();
  #crossings: LineCrossings | null = null;
  /** Null once one of them has changed its place. */
  #obstacles: Obstacles | null = null;
  readonly #host: SceneHost;
  /** The object where its holder puts it. */
  readonly #placed: (id: Id) => BoardObject | undefined;

  constructor(host: SceneHost, placed: (id: Id) => BoardObject | undefined) {
    this.#host = host;
    this.#placed = placed;
  }

  /** Null until the code for it is there. Until then no connector jumps over another one. */
  get crossings(): LineCrossings | null {
    if (areLaterPartsHere()) this.#crossings ??= new (later().LineCrossings)(this.#host);
    return this.#crossings;
  }

  get isWaiting(): boolean {
    return this.#routes.isWaiting;
  }

  /** Searches for some milliseconds. Returns the connectors with a new way. */
  work(budget: number): Iterable<Id> {
    return this.#routes.work(budget);
  }

  clear(): void {
    this.#obstacles = null;
    this.#connectors.clear();
    this.#crossings?.clear();
  }

  forgetObstacles(): void {
    this.#obstacles = null;
  }

  /** Keeps apart which objects are connectors. */
  note(id: Id, isConnector: boolean): void {
    if (isConnector || this.#connectors.has(id)) this.#crossings?.noteChange(id);
    if (isConnector) this.#connectors.add(id);
    else if (this.#connectors.delete(id)) this.#routes.forget(id);
  }

  /** Where the objects may be in the way, as long as there is any connector. */
  rectsInTheWay(ids: Iterable<Id>): Rect[] {
    return this.#connectors.size === 0 ? [] : this.obstacleRects(ids);
  }

  /** All connectors that may run differently after a change. The places before count too. */
  affectedBy(changed: ReadonlySet<Id>, before: readonly Rect[], own: ReadonlySet<Id>): Set<Id> {
    for (const id of own) this.#connectors.add(id);
    const affected = new Set(own);
    if (this.#connectors.size === 0) return affected;
    const rects = [...before, ...this.obstacleRects(changed)];
    for (const { object } of this.connectorsAt(changed)) affected.add(object.id);
    for (const id of this.#connectorsNear(rects, affected)) affected.add(id);
    return affected;
  }

  /** Whether neither a connector nor what it is at moves. */
  isAtRest(connector: Connector, shiftOf: (id: Id) => Point): boolean {
    return [connector.id, ...targetsOf(connector)].every((id) => {
      const { x, y } = shiftOf(id);
      return x === 0 && y === 0;
    });
  }

  /** Where a connector is taken to lead it elsewhere, null for all other objects. */
  lineGripsOf(object: BoardObject): LineGrips | null {
    if (object.kind !== 'connector') return null;
    const input = this.routeInput(object);
    // Whoever led it elsewhere now would lose how it runs already.
    if (object.props.route === 'elbow' && !isSearched(input)) return null;
    return gripsOnLine(input);
  }

  /** Whether the line runs so close to a place without a point there that it needs none. */
  isNeedless(connector: Connector, index: number, place: Point, reach: number): boolean {
    const input = this.routeInput(connector);
    if (input.route === 'elbow') return distanceToRoute(routeConnector(input), place) <= reach;
    const { start, end, points = [] } = input;
    const [before = start, after = end] = [points[index - 1], points[index]];
    return distanceToSegment(place, before, after) <= reach;
  }

  /** All connectors that run differently when the objects move: those among them and at them. */
  connectorsWith(ids: ReadonlySet<Id>): SceneObject[] {
    return [...this.#connectors].flatMap((id) => {
      const entry = this.#host.get(id);
      const moves = ids.has(id) || targetsOf(entry?.object).some((target) => ids.has(target));
      return entry !== undefined && moves ? entry : [];
    });
  }

  /** All connectors with an end at one of the objects. */
  connectorsAt(ids: ReadonlySet<Id>): SceneObject[] {
    return [...this.#connectors].flatMap((id) => {
      const entry = this.#host.get(id);
      return entry !== undefined && targetsOf(entry.object).some((target) => ids.has(target))
        ? entry
        : [];
    });
  }

  obstacleRects(ids: Iterable<Id>): Rect[] {
    return [...ids].flatMap((id) => {
      return this.#host.isApart(id) ? [] : (obstacleRect(this.#host.get(id)) ?? []);
    });
  }

  /** The others run the same whatever lies beside them. */
  #connectorsNear(rects: readonly Rect[], known: ReadonlySet<Id>): Id[] {
    return [...this.#connectors].filter((id) => {
      if (known.has(id)) return false;
      const entry = this.#host.get(id);
      if (entry?.object.kind !== 'connector' || !runsAround(entry.object)) return false;
      const area = grow(entry.rect, OBSTACLE_REACH);
      return rects.some((rect) => intersects(area, rect));
    });
  }

  wayOf(connector: Connector): Way {
    const input = this.routeInput(connector);
    return this.#routes.pathOf(connector.id, input);
  }

  /** Both ends at the middle of their sides, or where a person has put them. */
  #placesOf(
    connector: Connector,
    shiftOf: (id: Id) => Point,
  ): Record<EndName, Contact> & { readonly points: readonly Point[] } {
    const get = (id: Id): BoardObject | undefined => {
      const object = this.#host.get(id)?.object ?? this.#placed(id);
      return object === undefined ? undefined : shifted(object, shiftOf(id));
    };
    const rectOf = (target: BoardObject): Rect => {
      const entry = this.#host.get(target.id);
      return entry === undefined ? objectRect(target, get) : shownRect(entry, target.props);
    };
    const own = shifted(connector, shiftOf(connector.id));
    return {
      ...connectorEndsAt(own, get, rectOf),
      points: linePointsAt(own, get, rectOf),
    };
  }

  routeInput(connector: Connector, shift?: (id: Id) => Point): RouteInput {
    const shiftOf = shift ?? ((): Point => NOWHERE);
    const { route, bend, strokeWidth } = connector.props;
    const { start, end, points } = this.#placesOf(connector, shiftOf);
    const rectAt = (name: EndName): Rect | null => {
      const target = connector.props[name].object;
      const entry = target === null ? undefined : this.#host.get(target);
      return target === null || entry === undefined
        ? null
        : moved(rectWithName(entry), shiftOf(target));
    };
    const contacts = {
      ...{ start, startSide: start.side, end, endSide: end.side, route, bend, points },
      startTip: lengthOfTip(connector.props.startTip, strokeWidth),
      endTip: lengthOfTip(connector.props.endTip, strokeWidth),
    };
    if (route === 'elbow' && !runsAround(connector)) {
      return { ...contacts, obstacles: [], isDirect: true };
    }
    const area = grow(rectBetween(start, end), OBSTACLE_REACH);
    const targets = new Set(targetsOf(connector));
    const obstacles = route === 'elbow' ? this.#obstaclesIn(area, targets, shift) : [];
    return { ...contacts, startRect: rectAt('start'), endRect: rectAt('end'), obstacles };
  }

  /** What moves right now may come from anywhere, so then all of them are looked at. */
  #obstaclesIn(
    area: Rect,
    targets: ReadonlySet<Id>,
    shiftOf: ((id: Id) => Point) | undefined,
  ): Rect[] {
    this.#obstacles ??= new Obstacles(
      [...this.#host.all()].flatMap(({ object, rect }) =>
        isObstacle(object) && !this.#host.isApart(object.id) ? { id: object.id, rect } : [],
      ),
    );
    if (shiftOf === undefined) {
      return this.#obstacles.within(area).flatMap(({ id, rect }) => (targets.has(id) ? [] : rect));
    }
    return this.#obstacles.all.flatMap(({ id, rect }) => {
      if (targets.has(id)) return [];
      const { x, y } = shiftOf(id);
      const shown = x === 0 && y === 0 ? rect : moved(rect, { x, y });
      return intersects(shown, area) ? shown : [];
    });
  }
}

/** Whoever has set points has chosen the way. */
function runsAround({ props: { route, avoidsObjects, points } }: Connector): boolean {
  return route === 'elbow' && avoidsObjects && points.length === 0;
}

function shifted<T extends BoardObject>(object: T, by: Point): T {
  if (by.x === 0 && by.y === 0) return object;
  return { ...object, props: { ...object.props, ...movedBy(object, by) } };
}
