/**
 * One rectangle on the graphics card. Everything on the board consists of them, so all of it can be
 * drawn with one call, in the order of the layers.
 */
export const instanceFields = [
  // Left, top, width, height in board units, relative to the origin of the buffer.
  { name: 'rect', size: 4, type: 'float' },
  // Form, followed by three values whose meaning depends on it.
  { name: 'form', size: 4, type: 'float' },
  // Left, top, width, height within the page of the text atlas, from 0 to 1.
  { name: 'texture', size: 4, type: 'float' },
  { name: 'page', size: 1, type: 'float' },
  { name: 'opacity', size: 1, type: 'float' },
  // Radians, clockwise around the middle.
  { name: 'turn', size: 1, type: 'float' },
  { name: 'fill', size: 4, type: 'color' },
  { name: 'line', size: 4, type: 'color' },
] as const;

const NUMBERS = 17;
export const INSTANCE_BYTES = NUMBERS * 4;

/** The same numbers are written down in the shader. */
export const form = {
  paper: 0,
  rectangle: 1,
  ellipse: 2,
  diamond: 3,
  text: 4,
  bar: 5,
  frame: 6,
  handle: 7,
  // Pieces of a path. They give corners instead of a rectangle.
  triangle: 8,
  rim: 9,
  line: 10,
  // A piece of a ribbon, round at both ends.
  ribbon: 11,
  // Its run names the picture.
  picture: 12,
} as const;

/** What the rectangles of a run need besides their own numbers. */
export type RunLook = 'plain' | 'marker' | { readonly picture: string };

/** Rectangles in a row that are drawn together. */
export interface Run {
  readonly look: RunLook;
  readonly count: number;
}

export interface Instance {
  readonly form: (typeof form)[keyof typeof form];
  readonly values?: readonly [number, number, number];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly texture?: readonly [number, number, number, number];
  readonly page?: number;
  readonly opacity?: number;
  readonly turn?: number;
  readonly fill?: number;
  readonly line?: number;
}

/** Give a second place where others have their width and height. */
const withTwoPlaces: ReadonlySet<number> = new Set([
  ...[form.triangle, form.rim, form.line, form.ribbon],
]);
/** Give two more places where others have their part of a texture. */
const withFourPlaces: ReadonlySet<number> = new Set([form.triangle, form.rim]);

/** The same rectangles at another place. */
export function movedInstances(
  data: Uint32Array<ArrayBuffer>,
  by: { readonly x: number; readonly y: number },
): Uint32Array<ArrayBuffer> {
  const words = data.slice();
  const floats = new Float32Array(words.buffer);
  const move = (at: number): void => {
    floats[at] = (floats[at] ?? 0) + by.x;
    floats[at + 1] = (floats[at + 1] ?? 0) + by.y;
  };
  for (let start = 0; start < floats.length; start += NUMBERS) {
    const own = floats[start + 4] ?? 0;
    move(start);
    if (withTwoPlaces.has(own)) move(start + 2);
    if (!withFourPlaces.has(own)) continue;
    move(start + 8);
    move(start + 10);
  }
  return words;
}

/** Collects rectangles. Positions are kept relative to an origin, to stay precise far out. */
export class InstanceList {
  count = 0;
  readonly #runs: { look: RunLook; count: number }[] = [];
  #floats = new Float32Array(NUMBERS * 8);
  #words = new Uint32Array(this.#floats.buffer);

  /** The bytes so far. Valid until the next change. */
  get bytes(): Uint32Array<ArrayBuffer> {
    return this.#words.subarray(0, this.count * NUMBERS);
  }

  /** Valid until the next change, like the bytes. */
  get runs(): readonly Run[] {
    return this.#runs;
  }

  clear(): void {
    this.count = 0;
    this.#runs.length = 0;
  }

  /** What is added from here on looks like this. */
  beginRun(look: RunLook): void {
    const last = this.#runs.at(-1)?.look;
    // Every picture has a run of its own.
    if (typeof look === 'string' && look === last) return;
    this.#runs.push({ look, count: 0 });
  }

  add(instance: Instance, origin: { x: number; y: number }): void {
    this.#reserve(1);
    const [a, b, c] = instance.values ?? [0, 0, 0];
    const [left, top, width, height] = instance.texture ?? [0, 0, 0, 0];
    const start = this.count * NUMBERS;
    this.#floats.set(
      [
        instance.x - origin.x,
        instance.y - origin.y,
        instance.width,
        instance.height,
        instance.form,
        a,
        b,
        c,
        left,
        top,
        width,
        height,
        instance.page ?? 0,
        instance.opacity ?? 1,
        instance.turn ?? 0,
      ],
      start,
    );
    this.#words[start + 15] = instance.fill ?? 0;
    this.#words[start + 16] = instance.line ?? 0;
    this.#extendRun(1);
  }

  append(bytes: Uint32Array, runs: readonly Run[]): void {
    this.#reserve(bytes.length / NUMBERS);
    this.#words.set(bytes, this.count * NUMBERS);
    for (const { look, count } of runs) {
      if (count === 0) continue;
      this.beginRun(look);
      this.#extendRun(count);
    }
  }

  #extendRun(added: number): void {
    if (this.#runs.length === 0) this.beginRun('plain');
    const run = this.#runs.at(-1);
    if (run !== undefined) run.count += added;
    this.count += added;
  }

  #reserve(added: number): void {
    const needed = (this.count + added) * NUMBERS;
    if (needed <= this.#floats.length) return;
    const floats = new Float32Array(Math.max(needed, this.#floats.length * 2));
    const words = new Uint32Array(floats.buffer);
    words.set(this.#words);
    this.#floats = floats;
    this.#words = words;
  }
}
