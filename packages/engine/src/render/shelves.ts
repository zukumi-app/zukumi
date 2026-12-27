/** Place of a rectangle within a page, in pixels. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

interface Shelf {
  readonly y: number;
  readonly height: number;
  used: number;
}

/** Heights are rounded up, so that later texts of a similar height fit onto the same shelf. */
const STEP = 8;
/** A shelf may be this much higher than what is put on it. */
const LARGEST_WASTE = 1.5;

/** Packs rectangles into a square page, row by row. A page is only ever emptied as a whole. */
export class Shelves {
  readonly #side: number;
  #shelves: Shelf[] = [];

  constructor(side: number) {
    this.#side = side;
  }

  /** Null if there is no room left. */
  put(width: number, height: number): Spot | null {
    const rounded = Math.ceil(height / STEP) * STEP;
    const fitting = this.#shelves
      .filter(
        (shelf) =>
          shelf.height >= rounded &&
          shelf.height <= rounded * LARGEST_WASTE &&
          shelf.used + width <= this.#side,
      )
      .sort((a, b) => a.height - b.height)[0];
    const shelf = fitting ?? this.#open(width, rounded);
    if (shelf === null) return null;
    const spot = { x: shelf.used, y: shelf.y };
    shelf.used += width;
    return spot;
  }

  clear(): void {
    this.#shelves = [];
  }

  #open(width: number, height: number): Shelf | null {
    const last = this.#shelves.at(-1);
    const y = last === undefined ? 0 : last.y + last.height;
    if (width > this.#side || y + height > this.#side) return null;
    const shelf = { y, height, used: 0 };
    this.#shelves.push(shelf);
    return shelf;
  }
}
