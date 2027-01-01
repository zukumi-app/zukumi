import type { Id, PathCommand, Point } from '@zukumi/model';
import { placedPath } from '../kinds/paths.ts';
import { later } from '../later/index.ts';
import type { RouteInput } from './route-input.ts';
import { isSearched, routeConnector } from './route.ts';

interface KnownRoute {
  readonly key: string;
  readonly start: Point;
  readonly path: readonly PathCommand[];
}

interface Waiting {
  readonly key: string;
  readonly input: RouteInput;
}

/**
 * Remembers the ways of connectors. Searching a way around obstacles takes time, so new ones are
 * searched a few at a time, and until then the connector runs straight.
 */
export class RouteKeeper {
  readonly #known = new Map<Id, KnownRoute>();
  readonly #waiting = new Map<Id, Waiting>();
  readonly #now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  get isWaiting(): boolean {
    return this.#waiting.size > 0;
  }

  /**
   * The current way. It only changes if an end or an obstacle nearby does. If all of them have moved
   * together, the way has moved with them and need not be searched again.
   */
  pathOf(id: Id, input: RouteInput): readonly PathCommand[] {
    const key = keyOf(input);
    const known = this.#known.get(id);
    if (known?.key === key) {
      this.#waiting.delete(id);
      const by = { x: input.start.x - known.start.x, y: input.start.y - known.start.y };
      if (by.x === 0 && by.y === 0) return known.path;
      const path = placedPath(known.path, 1, by);
      this.#known.set(id, { key, start: input.start, path });
      return path;
    }
    if (isSearched(input) && input.isDirect !== true) {
      this.#waiting.set(id, { key, input });
      return routeConnector({ ...input, route: 'straight' });
    }
    this.#waiting.delete(id);
    return this.#remember(id, key, input);
  }

  /**
   * Searches waiting ways for some milliseconds, but always at least one. Returns the connectors
   * that have to be drawn again. An export passes `Infinity` to get all of them.
   */
  work(budget: number): Id[] {
    const end = this.#now() + budget;
    const found: Id[] = [];
    for (const [id, { key, input }] of this.#waiting) {
      if (found.length > 0 && this.#now() >= end) break;
      this.#waiting.delete(id);
      this.#remember(id, key, input);
      found.push(id);
    }
    return found;
  }

  forget(id: Id): void {
    this.#known.delete(id);
    this.#waiting.delete(id);
  }

  #remember(id: Id, key: string, input: RouteInput): readonly PathCommand[] {
    const path = routeConnector(input);
    this.#known.set(id, { key, start: input.start, path });
    return path;
  }
}

/** Everything as seen from the start. */
function keyOf(input: RouteInput): string {
  const { start, startSide, end, endSide, route, bend = 0, points = [] } = input;
  const { startRect = null, endRect = null } = input;
  const own = [startRect, endRect].filter((rect) => rect !== null);
  const isElbow = isSearched(input);
  const obstacles = isElbow ? [...later().nearObstacles(input), ...own] : [];
  const far = (value: number, from: number): number => Math.round((value - from) * 1_000) / 1_000;
  return [
    ...[
      isElbow || route !== 'elbow' ? route : 'straight',
      startSide,
      far(end.x, start.x),
      far(end.y, start.y),
      endSide,
      bend,
    ],
    ...points.flatMap(({ x, y }) => ['through', far(x, start.x), far(y, start.y)]),
    ...(isElbow ? tipsOf(input) : []),
    ...obstacles.flatMap(({ x, y, width, height }) => [
      ...[far(x, start.x), far(y, start.y), width, height],
    ]),
  ].join(' ');
}

function tipsOf({ startTip = 0, endTip = 0 }: RouteInput): readonly number[] {
  return [startTip, endTip];
}
