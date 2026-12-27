import type { Id, Rect } from '@zukumi/model';
import { intersects } from '../geometry.ts';

/** Board units. Most objects lie in one cell or in a few. */
const CELL = 512;
/** What covers more cells than this is looked at every time. */
const MOST_CELLS = 16;
/** More cells than a column of the largest board has. */
const COLUMN = 2 ** 20;

export interface Obstacle {
  readonly id: Id;
  readonly rect: Rect;
}

interface Placed extends Obstacle {
  readonly number: number;
}

/** What connectors run around, to be found without going through the whole board every time. */
export class Obstacles {
  readonly all: readonly Obstacle[];
  readonly #cells = new Map<number, Placed[]>();
  readonly #large: Placed[] = [];

  constructor(all: readonly Obstacle[]) {
    this.all = all;
    for (const [number, { id, rect }] of all.entries()) {
      const placed = { id, rect, number };
      if (cellCount(rect) > MOST_CELLS) {
        this.#large.push(placed);
        continue;
      }
      for (const cell of cellsOf(rect)) {
        const known = this.#cells.get(cell);
        if (known === undefined) this.#cells.set(cell, [placed]);
        else known.push(placed);
      }
    }
  }

  /** In the same order as all of them, because that decides between equally good ways. */
  within(area: Rect): readonly Obstacle[] {
    if (cellCount(area) > this.all.length) {
      return this.all.filter(({ rect }) => intersects(rect, area));
    }
    const near = new Set(this.#large);
    for (const cell of cellsOf(area)) {
      for (const placed of this.#cells.get(cell) ?? []) near.add(placed);
    }
    return [...near]
      .filter(({ rect }) => intersects(rect, area))
      .sort((a, b) => a.number - b.number);
  }
}

interface Range {
  readonly from: number;
  readonly to: number;
}

function rangeOf(start: number, length: number): Range {
  return { from: Math.floor(start / CELL), to: Math.floor((start + length) / CELL) };
}

function cellCount({ x, y, width, height }: Rect): number {
  const [columns, rows] = [rangeOf(x, width), rangeOf(y, height)];
  return (columns.to - columns.from + 1) * (rows.to - rows.from + 1);
}

function* cellsOf({ x, y, width, height }: Rect): Generator<number> {
  const [columns, rows] = [rangeOf(x, width), rangeOf(y, height)];
  for (let column = columns.from; column <= columns.to; column += 1) {
    for (let row = rows.from; row <= rows.to; row += 1) yield column * COLUMN + row;
  }
}
