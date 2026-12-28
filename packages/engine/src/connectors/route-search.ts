import { sides, type Point, type Rect } from '@zukumi/model';
import type { Grid, Journey, Obstacle } from './route-grid.ts';
import { opposite, steps } from './route-geometry.ts';
import { SearchQueue } from './search-queue.ts';

const BEND_COST = 60;
/** Length within the clearance of an obstacle counts this many times. */
const CROWDED_FACTOR = 10;
/** Among equally good places the bends lie halfway between both ends. */
const HALFWAY_DISCOUNT = 1;

/** Cheapest way over the grid (A*): short, with few bends and away from obstacles. */
export function findWay(grid: Grid, journey: Journey): Point[] | null {
  return new Search(grid, journey).run();
}

/** A state is a crossing together with the direction in which the way reached it. */
class Search {
  readonly #grid: Grid;
  readonly #journey: Journey;
  readonly #middle: Point;
  readonly #costs: Float64Array;
  readonly #previous: Int32Array;
  readonly #queue = new SearchQueue();

  constructor(grid: Grid, journey: Journey) {
    const { from, to } = journey;
    this.#grid = grid;
    this.#journey = journey;
    this.#middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    this.#costs = new Float64Array(grid.xs.length * grid.ys.length * sides.length).fill(Infinity);
    this.#previous = new Int32Array(this.#costs.length).fill(-1);
  }

  run(): Point[] | null {
    const { from, to, departure, arrival } = this.#journey;
    const { xs, ys } = this.#grid;
    const [column, row] = [xs.indexOf(from.x), ys.indexOf(from.y)];
    for (const heading of departure === null ? sides.keys() : [departure]) {
      this.#visit(this.#stateAt(column, row, heading), 0, -1);
    }
    for (let state = this.#queue.pop(); state !== undefined; state = this.#queue.pop()) {
      const heading = state % sides.length;
      const place = this.#placeOf(state);
      if (place.x === to.x && place.y === to.y) {
        if (arrival === null || heading === arrival) return this.#placesUpTo(state);
        if (heading !== opposite(arrival)) {
          const cost = (this.#costs[state] ?? 0) + BEND_COST;
          this.#visit(state - heading + arrival, cost, state);
        }
      }
      this.#goOn(state, place);
    }
    return null;
  }

  /** To every crossing beside this one, except back. */
  #goOn(state: number, place: Point): void {
    const { xs, ys, nearColumn, nearRow } = this.#grid;
    const heading = state % sides.length;
    const crossing = (state - heading) / sides.length;
    const column = crossing % xs.length;
    const row = (crossing - column) / xs.length;
    const cost = this.#costs[state] ?? 0;
    const bendCost = this.#bendCostAt(place);
    for (const [next, side] of sides.entries()) {
      if (next === opposite(heading)) continue;
      const step = steps[side];
      const [x, y] = [xs[column + step.x], ys[row + step.y]];
      if (x === undefined || y === undefined) continue;
      const near = step.x === 0 ? nearColumn[column] : nearRow[row];
      const length = weightedLength(place, { x, y }, near ?? []);
      if (length === Infinity) continue;
      const bend = next === heading ? 0 : bendCost;
      const reached = this.#stateAt(column + step.x, row + step.y, next);
      this.#visit(reached, cost + length + bend, state);
    }
  }

  #bendCostAt({ x, y }: Point): number {
    const isHalfway = x === this.#middle.x || y === this.#middle.y;
    return isHalfway ? BEND_COST - HALFWAY_DISCOUNT : BEND_COST;
  }

  #visit(state: number, cost: number, origin: number): void {
    const costs = this.#costs;
    if (cost >= (costs[state] ?? 0)) return;
    const { to, arrival } = this.#journey;
    const heading = state % sides.length;
    const crossing = state - heading;
    const place = this.#placeOf(state);
    // Turning here on a way found before is as cheap.
    const across = Math.min(
      costs[crossing + ((heading + 1) % sides.length)] ?? 0,
      costs[crossing + ((heading + 3) % sides.length)] ?? 0,
    );
    if (cost >= across + BEND_COST && !(place.x === to.x && place.y === to.y)) return;
    costs[state] = cost;
    this.#previous[state] = origin;
    this.#queue.push(state, cost + leastCost(place, heading, to, arrival));
  }

  #stateAt(column: number, row: number, heading: number): number {
    return (row * this.#grid.xs.length + column) * sides.length + heading;
  }

  #placeOf(state: number): Point {
    const { xs, ys } = this.#grid;
    const crossing = Math.floor(state / sides.length);
    const column = crossing % xs.length;
    return { x: xs[column] ?? 0, y: ys[(crossing - column) / xs.length] ?? 0 };
  }

  #placesUpTo(end: number): Point[] {
    const places: Point[] = [];
    for (let state = end; state !== -1; state = this.#previous[state] ?? -1) {
      places.push(this.#placeOf(state));
    }
    return places.reverse();
  }
}

/** Never more than the real cost, so that the first way found is the cheapest. */
function leastCost(place: Point, heading: number, to: Point, arrival: number | null): number {
  const [x, y] = [to.x - place.x, to.y - place.y];
  const step = steps[sides[heading] ?? 'top'];
  const isStraightAhead = x * step.y === 0 && y * step.x === 0 && x * step.x + y * step.y >= 0;
  const bends = leastBends(isStraightAhead, arrival === null ? null : arrival - heading);
  return Math.abs(x) + Math.abs(y) + bends * (BEND_COST - HALFWAY_DISCOUNT);
}

/** `turn` leads from the present direction to the one at the end, null for any. */
function leastBends(isStraightAhead: boolean, turn: number | null): number {
  if (turn !== null && turn % 2 !== 0) return 1;
  if (isStraightAhead) return 0;
  return turn === null ? 1 : 2;
}

interface Span {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function touches({ left, right, top, bottom }: Span, { x, y, width, height }: Rect): boolean {
  return right >= x && left <= x + width && bottom >= y && top <= y + height;
}

/** Unlike touching, the edge alone does not count. */
function crosses({ left, right, top, bottom }: Span, { x, y, width, height }: Rect): boolean {
  return right > x && left < x + width && bottom > y && top < y + height;
}

/** Infinite if an obstacle is in the way. */
function weightedLength(a: Point, b: Point, near: readonly Obstacle[]): number {
  const span: Span = {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
  let isCrowded = false;
  for (const { rect, zone } of near) {
    if (touches(span, rect)) return Infinity;
    isCrowded ||= crosses(span, zone);
  }
  const length = span.right - span.left + span.bottom - span.top;
  return isCrowded ? length * CROWDED_FACTOR : length;
}
