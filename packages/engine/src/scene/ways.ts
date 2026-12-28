import {
  connectorEnds,
  movedBy,
  type BoardObject,
  type Contact,
  type Id,
  type Point,
  type Rect,
} from '@zukumi/model';
import { RouteKeeper } from '../connectors/route-keeper.ts';
import { bendPoint, bendTowards } from '../connectors/route.ts';
import type { RouteInput } from '../connectors/route-input.ts';
import { grow, intersects, moved, rectBetween } from '../geometry.ts';
import type { Way } from '../kinds/kind-view.ts';
import { Obstacles } from './obstacles.ts';
import {
  type SceneObject,
  type Connector,
  targetsOf,
  isObstacle,
  obstacleRect,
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
  /** Null once one of them has changed its place. */
  #obstacles: Obstacles | null = null;
  readonly #host: SceneHost;
  /** The object where its holder puts it. */
  readonly #placed: (id: Id) => BoardObject | undefined;

  constructor(host: SceneHost, placed: (id: Id) => BoardObject | undefined) {
    this.#host = host;
    this.#placed = placed;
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
  }

  forgetObstacles(): void {
    this.#obstacles = null;
  }

  /** Keeps apart which objects are connectors. */
  note(id: Id, isConnector: boolean): void {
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

  /** Where a connector is taken to bend it, null if it always runs straight. */
  bendPointOf(object: BoardObject): Point | null {
    if (object.kind !== 'connector' || object.props.route === 'straight') return null;
    return bendPoint(this.routeInput(object));
  }

  /** How far a connector has to be bent so that its middle comes to a point. */
  bendTowards(connector: Connector, point: Point): number {
    return bendTowards(this.routeInput(connector), point);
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

  /** Only connectors with right angles run around other objects. */
  #connectorsNear(rects: readonly Rect[], known: ReadonlySet<Id>): Id[] {
    return [...this.#connectors].filter((id) => {
      if (known.has(id)) return false;
      const entry = this.#host.get(id);
      if (entry?.object.kind !== 'connector' || entry.object.props.route !== 'elbow') return false;
      const area = grow(entry.rect, OBSTACLE_REACH);
      return rects.some((rect) => intersects(area, rect));
    });
  }

  wayOf(connector: Connector): Way {
    const input = this.routeInput(connector);
    return this.#routes.pathOf(connector.id, input);
  }

  /** Both ends at the middle of their sides, or where a person has put them. */
  #endsOf(connector: Connector, shiftOf: (id: Id) => Point): Record<EndName, Contact> {
    return connectorEnds(
      shifted(connector, shiftOf(connector.id)),
      (id) => {
        const object = this.#host.get(id)?.object ?? this.#placed(id);
        return object === undefined ? undefined : shifted(object, shiftOf(id));
      },
      (id) => this.#host.get(id)?.box.height,
    );
  }

  routeInput(connector: Connector, shift?: (id: Id) => Point): RouteInput {
    const shiftOf = shift ?? ((): Point => NOWHERE);
    const { route, bend } = connector.props;
    const ends = this.#endsOf(connector, shiftOf);
    const rectAt = (end: EndName): Rect | null => {
      const target = connector.props[end].object;
      const entry = target === null ? undefined : this.#host.get(target);
      return target === null || entry === undefined ? null : moved(entry.rect, shiftOf(target));
    };
    const { start, end } = ends;
    const area = grow(rectBetween(start, end), OBSTACLE_REACH);
    const targets = new Set(targetsOf(connector));
    const obstacles = route === 'elbow' ? this.#obstaclesIn(area, targets, shift) : [];
    return {
      ...{ start, startSide: start.side, startRect: rectAt('start') },
      ...{ end, endSide: end.side, endRect: rectAt('end') },
      ...{ obstacles, route, bend },
    };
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

function shifted<T extends BoardObject>(object: T, by: Point): T {
  if (by.x === 0 && by.y === 0) return object;
  return { ...object, props: { ...object.props, ...movedBy(object, by) } };
}
