import { sides, type PathCommand, type Point, type Rect, type Side } from '@zukumi/model';
import { centerOf, clamp, contains, grow, intersects, rectBetween } from '../geometry.ts';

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

interface Obstacle {
  readonly rect: Rect;
  /** The clearance around it, less where another obstacle or an end is close. */
  readonly zone: Rect;
}

/** Crossing lines that a way may follow, with the obstacles near each line. */
interface Grid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly nearColumn: readonly (readonly Obstacle[])[];
  readonly nearRow: readonly (readonly Obstacle[])[];
}

interface Journey {
  readonly from: Point;
  readonly to: Point;
  /** Directions at both ends as positions in the list of steps, null for any. */
  readonly departure: number | null;
  readonly arrival: number | null;
}

const CLEARANCE = 18;
const BEND_COST = 60;
const MOST_OBSTACLES = 24;
const OBSTACLE_REACH = 90;
const CORNER_RADIUS = 10;
/** Length within the clearance of an obstacle counts this many times. */
const CROWDED_FACTOR = 10;
/** Among equally good places the bends lie halfway between both ends. */
const HALFWAY_DISCOUNT = 1;
/** Obstacles closer together leave no way between them. */
const NARROWEST_GAP = 8;
/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

const steps: Readonly<Record<Side, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Way of a connector. The same input always gives the same way. */
export function routeConnector(input: RouteInput): PathCommand[] {
  switch (input.route) {
    case 'straight':
      return roundedPath([input.start, input.end], []);
    case 'curved':
      return curvedPath(input);
    case 'elbow':
      return elbowPath(input);
  }
}

export function distanceToRoute(path: readonly PathCommand[], point: Point): number {
  return Math.min(...pairsOf(linePoints(path)).map(([a, b]) => distanceToSegment(point, a, b)));
}

/** Whether two lines cover each other all the way, also from opposite ends. */
export function isSameLine(one: readonly PathCommand[], other: readonly PathCommand[]): boolean {
  const [points, others] = [linePoints(one), linePoints(other)];
  const covers = (line: readonly Point[]): boolean =>
    line.length === points.length &&
    line.every((point, index) => distanceBetween(point, points[index] ?? point) < 1);
  return covers(others) || covers(others.reverse());
}

/** Whether any part of the line lies within the rectangle. */
export function touches(path: readonly PathCommand[], rect: Rect): boolean {
  return pairsOf(linePoints(path)).some(([a, b]) => reachesInto(rect, a, b));
}

/** Cuts away what lies beyond the sides, and looks whether something of the line is left. */
function reachesInto(rect: Rect, a: Point, b: Point): boolean {
  let [from, to] = [0, 1];
  for (const [start, end, least, most] of [
    [a.x, b.x, rect.x, rect.x + rect.width],
    [a.y, b.y, rect.y, rect.y + rect.height],
  ] as const) {
    if (start === end) {
      if (start < least || start > most) return false;
      continue;
    }
    const shares = [(least - start) / (end - start), (most - start) / (end - start)];
    from = Math.max(from, Math.min(...shares));
    to = Math.min(to, Math.max(...shares));
  }
  return from <= to;
}

/** The bend with which the middle runs through this point, or level with it. */
export function bendTowards(input: RouteInput, point: Point): number {
  if (input.route === 'straight') return 0;
  const middle = bendPoint({ ...input, bend: 0 });
  const across = acrossMiddle(input);
  return (point.x - middle.x) * across.x + (point.y - middle.y) * across.y;
}

/** Where a person takes hold of the middle to bend the connector. */
export function bendPoint(input: RouteInput): Point {
  const { route, start, end, bend = 0 } = input;
  if (route === 'straight') return between(start, end);
  const across = acrossMiddle(input);
  const by = { x: across.x * bend, y: across.y * bend };
  if (route === 'curved') {
    const [first, second] = controlPoints(input);
    // Halfway along a curve its control points count three times as much as its ends.
    return moved(between(between(start, end), between(first, second), 0.75), by);
  }
  const points = elbowPoints(input).points;
  const [a, b] = middlePiece(points);
  return moved(between(a, b), by);
}

function acrossMiddle(input: RouteInput): Point {
  if (input.route === 'elbow') {
    const [a, b] = middlePiece(elbowPoints(input).points);
    return isLevel(a, b) ? { x: 0, y: 1 } : { x: 1, y: 0 };
  }
  const { start, end } = input;
  const length = distanceBetween(start, end);
  if (length === 0) return { x: 0, y: 1 };
  return { x: (start.y - end.y) / length, y: (end.x - start.x) / length };
}

function controlPoints({ start, startSide, end, endSide }: RouteInput): [Point, Point] {
  const reach = distanceBetween(start, end) / 2;
  return [
    moveOut(start, startSide ?? sideFacing(start, end), reach),
    moveOut(end, endSide ?? sideFacing(end, start), reach),
  ];
}

function curvedPath(input: RouteInput): PathCommand[] {
  const { start, end, bend = 0 } = input;
  const across = acrossMiddle(input);
  // Both control points together make up three quarters of the middle.
  const by = { x: (across.x * bend) / 0.75, y: (across.y * bend) / 0.75 };
  const [first, second] = controlPoints(input).map((point) => moved(point, by)) as [Point, Point];
  return [
    ['M', start.x, start.y],
    ['C', first.x, first.y, second.x, second.y, end.x, end.y],
  ];
}

function sideFacing(from: Point, to: Point): Side {
  const [x, y] = [to.x - from.x, to.y - from.y];
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'top' : 'bottom';
}

function elbowPath(input: RouteInput): PathCommand[] {
  const { points, obstacles } = elbowPoints(input);
  return roundedPath(bent(points, input.bend ?? 0), obstacles);
}

/** Start, corners and end before a person has bent anything. */
function elbowPoints(input: RouteInput): { points: Point[]; obstacles: readonly Rect[] } {
  const { start, startSide, end, endSide, startRect = null, endRect = null } = input;
  // What is connected with something within it cannot be avoided.
  const own = [
    ...(startRect === null || contains(startRect, end) ? [] : [startRect]),
    ...(endRect === null || contains(endRect, start) ? [] : [endRect]),
  ];
  const near = [...nearObstacles(input), ...own];
  const journey: Journey = {
    from: startSide === null ? start : leave(start, startSide, end, endSide, near, startRect),
    to: endSide === null ? end : leave(end, endSide, start, startSide, near, endRect),
    departure: startSide === null ? null : sides.indexOf(startSide),
    arrival: endSide === null ? null : opposite(sides.indexOf(endSide)),
  };
  // What covers an end of the connector cannot be avoided.
  const obstacles = near.filter(
    (rect) => !contains(rect, journey.from) && !contains(rect, journey.to),
  );
  const way =
    findWay(gridAround(journey, input, obstacles), journey) ??
    findWay(gridAround(journey, input, []), journey) ??
    [];
  return { points: bendsOf([start, ...way, end]), obstacles };
}

/** Moves the middle piece. If it touches an end, the connector leaves there as before. */
function bent(points: readonly Point[], bend: number): readonly Point[] {
  const [a, b] = middlePiece(points);
  const length = distanceBetween(a, b);
  if (bend === 0 || length === 0) return points;
  const by = isLevel(a, b) ? { x: 0, y: bend } : { x: bend, y: 0 };
  const stub = Math.min(CLEARANCE, length / 4);
  const [index, last] = [points.indexOf(a), points.length - 2];
  const before = index === 0 ? [a, towards(a, b, stub)] : points.slice(0, index);
  const after = index === last ? [towards(b, a, stub), b] : points.slice(index + 2);
  const [from, to] = [
    index === 0 ? towards(a, b, stub) : a,
    index === last ? towards(b, a, stub) : b,
  ];
  return bendsOf([...before, moved(from, by), moved(to, by), ...after]);
}

/** The straight piece halfway along. */
function middlePiece(points: readonly Point[]): readonly [Point, Point] {
  const pieces = pairsOf(points);
  let rest = pieces.reduce((sum, [a, b]) => sum + distanceBetween(a, b), 0) / 2;
  const middle = pieces.find(([a, b]) => {
    rest -= distanceBetween(a, b);
    return rest <= 0;
  });
  const [first = { x: 0, y: 0 }] = points;
  return middle ?? [first, first];
}

function isLevel(a: Point, b: Point): boolean {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
}

function between(a: Point, b: Point, share = 0.5): Point {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

function moved(point: Point, by: Point): Point {
  return { x: point.x + by.x, y: point.y + by.y };
}

/** The obstacles that have a say in the way: close to both ends, and not too many. */
export function nearObstacles({ start, end, obstacles }: RouteInput): readonly Rect[] {
  const area = grow(rectBetween(start, end), OBSTACLE_REACH);
  const near = obstacles.filter((rect) => intersects(rect, area));
  if (near.length <= MOST_OBSTACLES) return near;
  return near
    .map((rect) => ({ rect, distance: distanceToSegment(centerOf(rect), start, end) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MOST_OBSTACLES)
    .map(({ rect }) => rect);
}

/** First point away from the object. With little room ahead it lies in the middle of it. */
function leave(
  point: Point,
  side: Side,
  other: Point,
  otherSide: Side | null,
  obstacles: readonly Rect[],
  own: Rect | null,
): Point {
  const edge = own === null ? point : moveOut(point, side, depthIn(own, point, side));
  const areFacing =
    otherSide !== null && sides.indexOf(otherSide) === opposite(sides.indexOf(side));
  const ahead = lengthAlong(side, edge, other);
  const rooms = obstacles.map((rect) => gapAhead(edge, side, rect) / 2);
  if (otherSide !== side) rooms.push(areFacing ? ahead / 2 : ahead);
  return moveOut(edge, side, Math.min(CLEARANCE, ...rooms.filter((room) => room > 0)));
}

/** How far it is out of the rectangle. The outline of a shape may lie well within it. */
function depthIn({ x, y, width, height }: Rect, point: Point, side: Side): number {
  const depths = {
    top: point.y - y,
    right: x + width - point.x,
    bottom: y + height - point.y,
    left: point.x - x,
  };
  return Math.max(0, depths[side]);
}

/** Zero if the rectangle does not lie straight ahead. */
function gapAhead(point: Point, side: Side, rect: Rect): number {
  const nearest = {
    x: clamp(point.x, rect.x, rect.x + rect.width),
    y: clamp(point.y, rect.y, rect.y + rect.height),
  };
  const isAside = steps[side].x === 0 ? nearest.x !== point.x : nearest.y !== point.y;
  return isAside ? 0 : lengthAlong(side, point, nearest);
}

function gridAround(
  { from, to }: Journey,
  { start, end }: RouteInput,
  rects: readonly Rect[],
): Grid {
  const obstacles = rects.map((rect) => ({ rect, zone: zoneOf(rect, rects, [from, to]) }));
  const xs = linesThrough(
    [from.x, to.x, start.x, end.x],
    obstacles.flatMap(({ zone }) => [zone.x, zone.x + zone.width]),
  );
  const ys = linesThrough(
    [from.y, to.y, start.y, end.y],
    obstacles.flatMap(({ zone }) => [zone.y, zone.y + zone.height]),
  );
  return {
    xs,
    ys,
    nearColumn: xs.map((x) =>
      obstacles.filter(({ zone }) => x > zone.x && x < zone.x + zone.width),
    ),
    nearRow: ys.map((y) => obstacles.filter(({ zone }) => y > zone.y && y < zone.y + zone.height)),
  };
}

function linesThrough(
  [from, to, start, end]: readonly [number, number, number, number],
  edges: readonly number[],
): number[] {
  const lines = new Set([from, to, (from + to) / 2, ...edges]);
  // Room to turn round where nothing else is near.
  for (const place of [start, end]) lines.add(place - CLEARANCE).add(place + CLEARANCE);
  return [...lines].sort((a, b) => a - b);
}

function zoneOf(rect: Rect, others: readonly Rect[], ends: readonly Point[]): Rect {
  const around = grow(rect, CLEARANCE);
  let [left, top, right, bottom] = [CLEARANCE, CLEARANCE, CLEARANCE, CLEARANCE];
  for (const other of others) {
    if (other.y < around.y + around.height && other.y + other.height > around.y) {
      left = roomWithin(left, rect.x - other.x - other.width);
      right = roomWithin(right, other.x - rect.x - rect.width);
    }
    if (other.x < around.x + around.width && other.x + other.width > around.x) {
      top = roomWithin(top, rect.y - other.y - other.height);
      bottom = roomWithin(bottom, other.y - rect.y - rect.height);
    }
  }
  // An end that lies closer than the clearance stays outside, on the side with the most room.
  for (const { x, y } of ends) {
    const [toLeft, toTop] = [rect.x - x, rect.y - y];
    const [toRight, toBottom] = [x - rect.x - rect.width, y - rect.y - rect.height];
    const most = Math.max(toLeft, toTop, toRight, toBottom);
    if (most === toLeft) left = Math.min(left, most);
    else if (most === toTop) top = Math.min(top, most);
    else if (most === toRight) right = Math.min(right, most);
    else bottom = Math.min(bottom, most);
  }
  return {
    x: rect.x - left,
    y: rect.y - top,
    width: rect.width + left + right,
    height: rect.height + top + bottom,
  };
}

function roomWithin(room: number, gap: number): number {
  return gap < NARROWEST_GAP ? room : Math.min(room, gap / 2);
}

/** Cheapest way over the grid (A*): short, with few bends and away from obstacles. */
function findWay(grid: Grid, { from, to, departure, arrival }: Journey): Point[] | null {
  const { xs, ys } = grid;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  // A state is a crossing together with the direction in which the way reached it.
  const costs = new Float64Array(xs.length * ys.length * sides.length).fill(Infinity);
  const previous = new Int32Array(costs.length).fill(-1);
  const queue = new Queue();

  function visit(column: number, row: number, heading: number, cost: number, origin: number): void {
    const crossing = (row * xs.length + column) * sides.length;
    const state = crossing + heading;
    if (cost >= (costs[state] ?? 0)) return;
    const place = { x: xs[column] ?? 0, y: ys[row] ?? 0 };
    // Turning here on a way found before is as cheap.
    const across = Math.min(
      costs[crossing + ((heading + 1) % sides.length)] ?? 0,
      costs[crossing + ((heading + 3) % sides.length)] ?? 0,
    );
    if (cost >= across + BEND_COST && !(place.x === to.x && place.y === to.y)) return;
    costs[state] = cost;
    previous[state] = origin;
    queue.push(state, cost + leastCost(place, heading, to, arrival));
  }

  for (const heading of departure === null ? sides.keys() : [departure]) {
    visit(xs.indexOf(from.x), ys.indexOf(from.y), heading, 0, -1);
  }
  for (let state = queue.pop(); state !== undefined; state = queue.pop()) {
    const heading = state % sides.length;
    const crossing = (state - heading) / sides.length;
    const column = crossing % xs.length;
    const row = (crossing - column) / xs.length;
    const place = { x: xs[column] ?? 0, y: ys[row] ?? 0 };
    const cost = costs[state] ?? 0;
    if (place.x === to.x && place.y === to.y) {
      if (arrival === null || heading === arrival) return placesUpTo(state, previous, grid);
      if (heading !== opposite(arrival)) visit(column, row, arrival, cost + BEND_COST, state);
    }
    const isHalfway = place.x === middle.x || place.y === middle.y;
    const bendCost = isHalfway ? BEND_COST - HALFWAY_DISCOUNT : BEND_COST;
    for (const [next, side] of sides.entries()) {
      if (next === opposite(heading)) continue;
      const step = steps[side];
      const [x, y] = [xs[column + step.x], ys[row + step.y]];
      if (x === undefined || y === undefined) continue;
      const near = (step.x === 0 ? grid.nearColumn[column] : grid.nearRow[row]) ?? [];
      const length = weightedLength(place, { x, y }, near);
      if (length === Infinity) continue;
      const bend = next === heading ? 0 : bendCost;
      visit(column + step.x, row + step.y, next, cost + length + bend, state);
    }
  }
  return null;
}

/** Never more than the real cost, so that the first way found is the cheapest. */
function leastCost(place: Point, heading: number, to: Point, arrival: number | null): number {
  const [x, y] = [to.x - place.x, to.y - place.y];
  const step = steps[sides[heading] ?? 'top'];
  const isStraightAhead = x * step.y === 0 && y * step.x === 0 && x * step.x + y * step.y >= 0;
  const isSameAxis = arrival === null || (arrival - heading) % 2 === 0;
  const leastBends = isSameAxis ? (isStraightAhead ? 0 : arrival === null ? 1 : 2) : 1;
  return Math.abs(x) + Math.abs(y) + leastBends * (BEND_COST - HALFWAY_DISCOUNT);
}

/** Infinite if an obstacle is in the way. */
function weightedLength(a: Point, b: Point, near: readonly Obstacle[]): number {
  const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  let isCrowded = false;
  for (const { rect, zone } of near) {
    const touches =
      right >= rect.x &&
      left <= rect.x + rect.width &&
      bottom >= rect.y &&
      top <= rect.y + rect.height;
    if (touches) return Infinity;
    isCrowded ||=
      right > zone.x && left < zone.x + zone.width && bottom > zone.y && top < zone.y + zone.height;
  }
  return (right - left + bottom - top) * (isCrowded ? CROWDED_FACTOR : 1);
}

function placesUpTo(end: number, previous: Int32Array, { xs, ys }: Grid): Point[] {
  const places: Point[] = [];
  for (let state = end; state !== -1; state = previous[state] ?? -1) {
    const crossing = Math.floor(state / sides.length);
    const column = crossing % xs.length;
    places.push({ x: xs[column] ?? 0, y: ys[(crossing - column) / xs.length] ?? 0 });
  }
  return places.reverse();
}

interface Entry {
  readonly state: number;
  readonly priority: number;
}

/** Binary heap. The state decides between equal priorities, so that the result never varies. */
class Queue {
  readonly #entries: Entry[] = [];

  push(state: number, priority: number): void {
    const entry = { state, priority };
    let index = this.#entries.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const above = this.#entries[parent];
      if (above === undefined || !comesBefore(entry, above)) break;
      this.#entries[index] = above;
      index = parent;
    }
    this.#entries[index] = entry;
  }

  pop(): number | undefined {
    const [first] = this.#entries;
    const last = this.#entries.pop();
    if (last !== undefined && this.#entries.length > 0) this.#sink(last);
    return first?.state;
  }

  #sink(entry: Entry): void {
    let index = 0;
    for (;;) {
      const [left, right] = [this.#entries[2 * index + 1], this.#entries[2 * index + 2]];
      const isRight = left !== undefined && right !== undefined && comesBefore(right, left);
      const child = isRight ? right : left;
      if (child === undefined || !comesBefore(child, entry)) break;
      this.#entries[index] = child;
      index = 2 * index + (isRight ? 2 : 1);
    }
    this.#entries[index] = entry;
  }
}

function comesBefore(a: Entry, b: Entry): boolean {
  return a.priority === b.priority ? a.state < b.state : a.priority < b.priority;
}

/** Leaves out points on the way straight ahead. */
function bendsOf(points: readonly Point[]): Point[] {
  const bends: Point[] = [];
  for (const point of points) {
    const [last, before] = [bends.at(-1), bends.at(-2)];
    if (last?.x === point.x && last.y === point.y) continue;
    const isStraight =
      (before?.x === last?.x && last?.x === point.x) ||
      (before?.y === last?.y && last?.y === point.y);
    if (isStraight) bends.pop();
    bends.push(point);
  }
  return bends;
}

/** Corners stay sharp where a round one would cut into an obstacle. */
function roundedPath(points: readonly Point[], obstacles: readonly Rect[]): PathCommand[] {
  const [first = { x: 0, y: 0 }] = points;
  const last = points.at(-1) ?? first;
  const path: PathCommand[] = [['M', first.x, first.y]];
  for (const [index, corner] of points.slice(1, -1).entries()) {
    const [before = corner, after = corner] = [points[index], points[index + 2]];
    const radius = Math.min(
      CORNER_RADIUS,
      distanceBetween(before, corner) / 2,
      distanceBetween(corner, after) / 2,
    );
    const [from, to] = [towards(corner, before, radius), towards(corner, after, radius)];
    if (obstacles.some((rect) => intersects(rect, rectBetween(from, to)))) {
      path.push(['L', corner.x, corner.y]);
      continue;
    }
    const control = towards(from, corner, radius * ROUNDNESS);
    const nextControl = towards(to, corner, radius * ROUNDNESS);
    path.push(
      ['L', from.x, from.y],
      ['C', control.x, control.y, nextControl.x, nextControl.y, to.x, to.y],
    );
  }
  path.push(['L', last.x, last.y]);
  return path;
}

/** The path as points on straight lines. */
function linePoints(path: readonly PathCommand[]): Point[] {
  const points: Point[] = [];
  for (const command of path) {
    if (command[0] === 'Z') continue;
    if (command[0] === 'C') {
      const [, x1, y1, x2, y2, x, y] = command;
      const start = points.at(-1) ?? { x: x1, y: y1 };
      points.push(...curvePoints(start, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }));
    } else {
      points.push({ x: command[1], y: command[2] });
    }
  }
  return points;
}

/** Points on a curve after its start, close enough together to look round. */
function curvePoints(start: Point, first: Point, second: Point, end: Point): Point[] {
  const length =
    distanceBetween(start, first) + distanceBetween(first, second) + distanceBetween(second, end);
  const count = Math.ceil(2 * Math.sqrt(length)) + 1;
  return Array.from({ length: count }, (_, index) => {
    const share = (index + 1) / count;
    const rest = 1 - share;
    const weights = [rest ** 3, 3 * rest ** 2 * share, 3 * rest * share ** 2, share ** 3] as const;
    return {
      x: weights[0] * start.x + weights[1] * first.x + weights[2] * second.x + weights[3] * end.x,
      y: weights[0] * start.y + weights[1] * first.y + weights[2] * second.y + weights[3] * end.y,
    };
  });
}

function pairsOf(points: readonly Point[]): (readonly [Point, Point])[] {
  return points.slice(1).map((point, index) => [points[index] ?? point, point] as const);
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const squared = x ** 2 + y ** 2;
  const share = squared === 0 ? 0 : ((point.x - a.x) * x + (point.y - a.y) * y) / squared;
  const nearest = clamp(share, 0, 1);
  return distanceBetween(point, { x: a.x + x * nearest, y: a.y + y * nearest });
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function towards(from: Point, to: Point, length: number): Point {
  const share = length / distanceBetween(from, to);
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

function moveOut(point: Point, side: Side, by: number): Point {
  return { x: point.x + steps[side].x * by, y: point.y + steps[side].y * by };
}

function lengthAlong(side: Side, from: Point, to: Point): number {
  return (to.x - from.x) * steps[side].x + (to.y - from.y) * steps[side].y;
}

/** The sides go around clockwise. */
function opposite(heading: number): number {
  return (heading + 2) % sides.length;
}
