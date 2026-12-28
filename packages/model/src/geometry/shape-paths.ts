import type { Point } from '../base.ts';

/** Areas are filled by the non-zero rule. Without `Z` a line stays open. */
export type PathCommand =
  | readonly ['M' | 'L', number, number]
  | readonly ['Q', number, number, number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Z'];

export const shapeVariants = [
  'rectangle',
  'rounded_rectangle',
  'ellipse',
  'diamond',
  'triangle',
  'parallelogram',
  'trapezoid',
  'pentagon',
  'hexagon',
  'octagon',
  'star',
  'arrow',
  'process',
  'speech_bubble',
  'cylinder',
] as const;
export type ShapeVariant = (typeof shapeVariants)[number];

/** Clockwise, so that the opposite is two further. */
export const sides = ['top', 'right', 'bottom', 'left'] as const;
export type Side = (typeof sides)[number];

type Outline = (width: number, height: number) => PathCommand[];
type Share = readonly [x: number, y: number];

/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;
const CORNER_RADIUS = 20;
/** Radius of the inner corners of a star whose edges run on into each other. */
const STAR_WAIST = Math.sin(Math.PI / 10) / Math.sin((3 * Math.PI) / 10);
const OCTAGON_CORNER = 1 - Math.SQRT1_2;

const outlines: Readonly<Record<ShapeVariant, Outline>> = {
  rectangle: polygon([0, 0], [1, 0], [1, 1], [0, 1]),
  rounded_rectangle: (width, height) => roundedRectangle(width, height),
  ellipse,
  diamond: polygon([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]),
  triangle: polygon([0.5, 0], [1, 1], [0, 1]),
  parallelogram: polygon([0.2, 0], [1, 0], [0.8, 1], [0, 1]),
  trapezoid: polygon([0.2, 0], [0.8, 0], [1, 1], [0, 1]),
  pentagon: polygon(...cornersAround([1, 1, 1, 1, 1])),
  hexagon: polygon([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]),
  octagon: polygon(
    [OCTAGON_CORNER, 0],
    [1 - OCTAGON_CORNER, 0],
    [1, OCTAGON_CORNER],
    [1, 1 - OCTAGON_CORNER],
    [1 - OCTAGON_CORNER, 1],
    [OCTAGON_CORNER, 1],
    [0, 1 - OCTAGON_CORNER],
    [0, OCTAGON_CORNER],
  ),
  star: polygon(...cornersAround(Array.from({ length: 5 }, () => [1, STAR_WAIST]).flat())),
  arrow,
  process: (width, height) => [
    ...outlines.rectangle(width, height),
    ['M', width * 0.1, 0],
    ['L', width * 0.1, height],
    ['M', width * 0.9, 0],
    ['L', width * 0.9, height],
  ],
  speech_bubble: (width, height) =>
    roundedRectangle(width, height * 0.8, [
      ['L', width * 0.4, height * 0.8],
      ['L', width * 0.2, height],
      ['L', width * 0.2, height * 0.8],
    ]),
  cylinder,
};

/** Lines of a shape with its top left corner at 0, 0. */
export function shapePath(variant: ShapeVariant, width: number, height: number): PathCommand[] {
  return outlines[variant](width, height);
}

/** Distance to the nearest line of the shape, negative inside. */
export function distanceToShape(
  variant: ShapeVariant,
  width: number,
  height: number,
  point: Point,
): number {
  const lines = linesOf(shapePath(variant, width, height));
  const distance = Math.min(
    ...lines.flatMap((line) => pairsOf(line).map(([a, b]) => distanceToSegment(point, a, b))),
  );
  const turns = lines.reduce((sum, line) => sum + turnsAround(point, line), 0);
  return turns === 0 ? distance : -distance;
}

/** The closest place on the outline, whatever lines run within it. */
export function nearestOnShape(
  variant: ShapeVariant,
  width: number,
  height: number,
  point: Point,
): Point {
  // The first line of every shape runs around it.
  const [outline = []] = linesOf(shapePath(variant, width, height));
  const [first = point, ...others] = pairsOf(outline).map(([a, b]) =>
    nearestOnSegment(point, a, b),
  );
  const distanceTo = ({ x, y }: Point): number => Math.hypot(x - point.x, y - point.y);
  return others.reduce(
    (best, place) => (distanceTo(place) < distanceTo(best) ? place : best),
    first,
  );
}

type Middles = Readonly<Record<Side, Point>>;

/** Boards have many shapes of few sizes, and every connector asks about both of its ends. */
const knownPoints = new Map<string, Middles>();
const MOST_KNOWN = 500;

/** Where connectors touch the outline in the middle of each side. */
export function connectionPoints(variant: ShapeVariant, width: number, height: number): Middles {
  const key = `${variant} ${String(width)} ${String(height)}`;
  const known = knownPoints.get(key);
  if (known !== undefined) return known;
  const points = middlesOf(variant, width, height);
  if (knownPoints.size >= MOST_KNOWN) knownPoints.clear();
  knownPoints.set(key, points);
  return points;
}

function middlesOf(variant: ShapeVariant, width: number, height: number): Middles {
  const pairs = linesOf(shapePath(variant, width, height)).flatMap(pairsOf);
  const [x, y] = [width / 2, height / 2];
  const level = pairs.flatMap(([a, b]) => crossingsAt(y, [a.y, b.y], [a.x, b.x]));
  const upright = pairs.flatMap(([a, b]) => crossingsAt(x, [a.x, b.x], [a.y, b.y]));
  return {
    top: { x, y: Math.min(...upright) },
    right: { x: Math.max(...level), y },
    bottom: { x, y: Math.max(...upright) },
    left: { x: Math.min(...level), y },
  };
}

/** Straight lines through corners given as shares of width and height. */
function polygon(...corners: readonly Share[]): Outline {
  return (width, height) => [
    ...corners.map(([x, y], index) => [index === 0 ? 'M' : 'L', x * width, y * height] as const),
    ['Z'],
  ];
}

/** Corners at equal angles, the first at the top, stretched to fill width and height. */
function cornersAround(radii: readonly number[]): Share[] {
  const corners = radii.map((radius, index) => {
    const angle = (2 * Math.PI * index) / radii.length;
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) };
  });
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  return corners.map(({ x, y }) => [(x - left) / width, (y - top) / height]);
}

function roundedRectangle(
  width: number,
  height: number,
  bottomEdge: readonly PathCommand[] = [],
): PathCommand[] {
  const radius = Math.min(CORNER_RADIUS, width / 5, height / 5);
  const control = radius * (1 - ROUNDNESS);
  return [
    ['M', radius, 0],
    ['L', width - radius, 0],
    ['C', width - control, 0, width, control, width, radius],
    ['L', width, height - radius],
    ['C', width, height - control, width - control, height, width - radius, height],
    ...bottomEdge,
    ['L', radius, height],
    ['C', control, height, 0, height - control, 0, height - radius],
    ['L', 0, radius],
    ['C', 0, control, control, 0, radius, 0],
    ['Z'],
  ];
}

function ellipse(width: number, height: number): PathCommand[] {
  return [
    ['M', 0, height / 2],
    ...upperArc(width, height / 2),
    ...lowerArc(width, height / 2, height / 2),
    ['Z'],
  ];
}

function cylinder(width: number, height: number): PathCommand[] {
  const rim = Math.min(width * 0.15, height / 4);
  return [
    ['M', 0, rim],
    ...upperArc(width, rim),
    ['L', width, height - rim],
    ...lowerArc(width, height - rim, rim),
    ['Z'],
    ['M', width, rim],
    ...lowerArc(width, rim, rim),
  ];
}

/** From the left over the top edge to the right. */
function upperArc(width: number, radius: number): PathCommand[] {
  const [middle, controlX, controlY] = [width / 2, (width / 2) * ROUNDNESS, radius * ROUNDNESS];
  return [
    ['C', 0, radius - controlY, middle - controlX, 0, middle, 0],
    ['C', middle + controlX, 0, width, radius - controlY, width, radius],
  ];
}

/** From the right through the lowest point to the left. */
function lowerArc(width: number, y: number, radius: number): PathCommand[] {
  const [middle, controlX, controlY] = [width / 2, (width / 2) * ROUNDNESS, radius * ROUNDNESS];
  const bottom = y + radius;
  return [
    ['C', width, y + controlY, middle + controlX, bottom, middle, bottom],
    ['C', middle - controlX, bottom, 0, y + controlY, 0, y],
  ];
}

function arrow(width: number, height: number): PathCommand[] {
  const neck = width - Math.min(width, height) / 2;
  return [
    ['M', 0, height / 4],
    ['L', neck, height / 4],
    ['L', neck, 0],
    ['L', width, height / 2],
    ['L', neck, height],
    ['L', neck, (height * 3) / 4],
    ['L', 0, (height * 3) / 4],
    ['Z'],
  ];
}

/** The path as lines through points. Curves deviate by less than a tenth of a unit. */
function linesOf(path: readonly PathCommand[]): Point[][] {
  const lines: Point[][] = [];
  let line: Point[] = [];
  let last: Point = { x: 0, y: 0 };
  for (const command of path) {
    switch (command[0]) {
      case 'M':
        last = { x: command[1], y: command[2] };
        line = [last];
        lines.push(line);
        break;
      case 'L':
        last = { x: command[1], y: command[2] };
        line.push(last);
        break;
      case 'Q':
      case 'C': {
        const points = curvePoints([last, ...pointsOf(command)]);
        line.push(...points);
        last = points.at(-1) ?? last;
        break;
      }
      case 'Z':
        last = line[0] ?? last;
        line.push(last);
    }
  }
  return lines;
}

function pointsOf([, ...numbers]: PathCommand): Point[] {
  const points: Point[] = [];
  for (let index = 0; index < numbers.length; index += 2) {
    points.push({ x: numbers[index] ?? 0, y: numbers[index + 1] ?? 0 });
  }
  return points;
}

/** Points on a curve after its start, given start, control points and end. */
function curvePoints(controls: readonly Point[]): Point[] {
  const length = pairsOf(controls).reduce(
    (sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y),
    0,
  );
  const steps = Math.ceil(2 * Math.sqrt(length)) + 1;
  const points: Point[] = [];
  for (let step = 1; step <= steps; step += 1) points.push(pointOnCurve(controls, step / steps));
  return points;
}

/** Every control point pulls with a weight of its own. All weights together are 1. */
function pointOnCurve(controls: readonly Point[], share: number): Point {
  const degree = controls.length - 1;
  const at = { x: 0, y: 0 };
  let ways = 1;
  for (const [index, { x, y }] of controls.entries()) {
    const weight = ways * share ** index * (1 - share) ** (degree - index);
    at.x += x * weight;
    at.y += y * weight;
    ways = (ways * (degree - index)) / (index + 1);
  }
  return at;
}

function pairsOf(points: readonly Point[]): (readonly [Point, Point])[] {
  return points.slice(1).map((point, index) => [points[index] ?? point, point] as const);
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const { x, y } = nearestOnSegment(point, a, b);
  return Math.hypot(x - point.x, y - point.y);
}

function nearestOnSegment(point: Point, a: Point, b: Point): Point {
  const [alongX, alongY] = [b.x - a.x, b.y - a.y];
  const squared = alongX ** 2 + alongY ** 2;
  const share = squared === 0 ? 0 : ((point.x - a.x) * alongX + (point.y - a.y) * alongY) / squared;
  const nearest = Math.min(1, Math.max(0, share));
  return { x: a.x + alongX * nearest, y: a.y + alongY * nearest };
}

/** How often the closed line runs around the point. */
function turnsAround(point: Point, line: readonly Point[]): number {
  const [first] = line;
  const closed = first === undefined ? [] : [...line, first];
  return pairsOf(closed).reduce((turns, [a, b]) => {
    const isBelow = a.y <= point.y;
    if (isBelow === b.y <= point.y) return turns;
    const side = (b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y);
    if (isBelow) return side > 0 ? turns + 1 : turns;
    return side < 0 ? turns - 1 : turns;
  }, 0);
}

/** Places along a segment where it meets a level. Both ends, if it runs along the level. */
function crossingsAt(
  level: number,
  [fromLevel, toLevel]: readonly [number, number],
  [from, to]: readonly [number, number],
): number[] {
  if ((fromLevel - level) * (toLevel - level) > 0) return [];
  if (fromLevel === toLevel) return [from, to];
  return [from + ((to - from) * (level - fromLevel)) / (toLevel - fromLevel)];
}
