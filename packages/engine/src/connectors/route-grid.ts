import type { Point, Rect } from '@zukumi/model';
import { grow } from '../geometry.ts';

export interface Obstacle {
  readonly rect: Rect;
  /** The clearance around it, less where another obstacle or an end is close. */
  readonly zone: Rect;
}

/** Crossing lines that a way may follow, with the obstacles near each line. */
export interface Grid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly nearColumn: readonly (readonly Obstacle[])[];
  readonly nearRow: readonly (readonly Obstacle[])[];
}

export interface Journey {
  readonly from: Point;
  readonly to: Point;
  /** Directions at both ends as positions in the list of steps, null for any. */
  readonly departure: number | null;
  readonly arrival: number | null;
}

interface Ends {
  readonly start: Point;
  readonly end: Point;
}

export const CLEARANCE = 18;
/** Obstacles closer together leave no way between them. */
const NARROWEST_GAP = 8;

export function gridAround(
  { from, to }: Journey,
  { start, end }: Ends,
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

/** How far a zone reaches beyond each side of its rectangle. */
interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const roomSides = ['left', 'top', 'right', 'bottom'] as const;

function zoneOf(rect: Rect, others: readonly Rect[], ends: readonly Point[]): Rect {
  const room = roomAmong(rect, others);
  // An end that lies closer than the clearance stays outside, on the side with the most room.
  for (const { x, y } of ends) {
    const gaps: Room = {
      left: rect.x - x,
      top: rect.y - y,
      right: x - rect.x - rect.width,
      bottom: y - rect.y - rect.height,
    };
    const most = Math.max(gaps.left, gaps.top, gaps.right, gaps.bottom);
    const side = roomSides.find((name) => gaps[name] === most) ?? 'bottom';
    room[side] = Math.min(room[side], most);
  }
  return {
    x: rect.x - room.left,
    y: rect.y - room.top,
    width: rect.width + room.left + room.right,
    height: rect.height + room.top + room.bottom,
  };
}

function roomAmong(rect: Rect, others: readonly Rect[]): Room {
  const around = grow(rect, CLEARANCE);
  const room = { left: CLEARANCE, top: CLEARANCE, right: CLEARANCE, bottom: CLEARANCE };
  for (const other of others) {
    if (other.y < around.y + around.height && other.y + other.height > around.y) {
      room.left = roomWithin(room.left, rect.x - other.x - other.width);
      room.right = roomWithin(room.right, other.x - rect.x - rect.width);
    }
    if (other.x < around.x + around.width && other.x + other.width > around.x) {
      room.top = roomWithin(room.top, rect.y - other.y - other.height);
      room.bottom = roomWithin(room.bottom, other.y - rect.y - rect.height);
    }
  }
  return room;
}

function roomWithin(room: number, gap: number): number {
  return gap < NARROWEST_GAP ? room : Math.min(room, gap / 2);
}
