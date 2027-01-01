import { ByteReader } from './byte-reader.ts';
import { type Outline, type OutlinePoint, readOutlines } from './outlines.ts';
import { type Shift, type Shifts, Variations, weightPosition } from './variations.ts';
import { type FontTables, readTables } from './woff2.ts';

export type Contour = readonly OutlinePoint[];

export interface Glyph {
  readonly advance: number;
  readonly contours: readonly Contour[];
}

export interface FontInstance {
  readonly unitsPerEm: number;
  /** By code point. */
  readonly glyphs: ReadonlyMap<number, Glyph>;
}

/** Points behind the last one of an outline, which stand for its margins. */
const MARGIN_POINTS = 4;
const NO_SHIFT: Shift = { x: 0, y: 0 };

/** Reads the outlines of a font at one weight. A font that is not variable has no other. */
export function readInstance(file: Uint8Array, weight: number): FontInstance {
  const tables = readTables(file);
  const glyphs = tables.get('glyf');
  if (glyphs === undefined) throw new Error('The font has no outlines.');
  const reader = new GlyphReader(
    readOutlines(glyphs),
    readAdvances(tables),
    tables.has('fvar') ? variationsAt(tables, weight) : UNCHANGED,
  );
  return {
    unitsPerEm: new ByteReader(bytesOf(tables, 'head'), 18).uint16(),
    glyphs: new Map(
      [...readCharacters(bytesOf(tables, 'cmap'))].map(([code, glyph]) => [
        code,
        reader.read(glyph),
      ]),
    ),
  };
}

type Shifting = Pick<Variations, 'shiftsOf'>;
const UNCHANGED: Shifting = { shiftsOf: () => [] };

function variationsAt(tables: FontTables, weight: number): Variations {
  const position = weightPosition(weight, bytesOf(tables, 'fvar'), tables.get('avar')?.bytes);
  return new Variations(bytesOf(tables, 'gvar'), position);
}

class GlyphReader {
  readonly #outlines: readonly Outline[];
  readonly #advances: readonly number[];
  readonly #variations: Shifting;

  constructor(outlines: readonly Outline[], advances: readonly number[], variations: Shifting) {
    this.#outlines = outlines;
    this.#advances = advances;
    this.#variations = variations;
  }

  read(index: number): Glyph {
    const outline = this.#outlines[index];
    if (outline === undefined) throw new Error('The font lacks a glyph it refers to.');
    const count =
      outline.type === 'simple'
        ? outline.contours.reduce((sum, { length }) => sum + length, 0)
        : outline.components.length;
    const steps = this.#variations.shiftsOf(index, count + MARGIN_POINTS);
    const marginShift = (margin: number): number =>
      steps.reduce((sum, step) => sum + (step.get(count + margin)?.x ?? 0), 0);
    const [left, right] = [marginShift(0), marginShift(1)];
    const contours =
      outline.type === 'simple'
        ? shiftedContours(outline.contours, steps)
        : outline.components.flatMap(({ glyph, x, y, matrix: [xx, xy, yx, yy] }, component) => {
            const by = sumOf(steps.map((step) => step.get(component) ?? NO_SHIFT));
            return this.read(glyph).contours.map((contour) =>
              contour.map((point) => ({
                x: xx * point.x + yx * point.y + x + by.x,
                y: xy * point.x + yy * point.y + y + by.y,
                isOnLine: point.isOnLine,
              })),
            );
          });
    return {
      advance: (this.#advances[index] ?? this.#advances.at(-1) ?? 0) + right - left,
      contours: contours.map((contour) =>
        contour.map((point) => ({ ...point, x: point.x - left })),
      ),
    };
  }
}

function shiftedContours(contours: readonly Contour[], steps: readonly Shifts[]): Contour[] {
  let first = 0;
  return contours.map((contour) => {
    const start = first;
    first += contour.length;
    const shifts = steps.map((step) => shiftsAlong(contour, start, step));
    return contour.map((point, index) => {
      const by = sumOf(shifts.map((shift) => shift[index] ?? NO_SHIFT));
      return { ...point, x: point.x + by.x, y: point.y + by.y };
    });
  });
}

/** Points without a shift of their own follow their neighbours along the outline. */
function shiftsAlong(contour: Contour, start: number, step: Shifts): Shift[] {
  const known = contour.flatMap((_, index) => (step.has(start + index) ? index : []));
  const shiftOf = (index: number): Shift => step.get(start + index) ?? NO_SHIFT;
  const [first, last] = [known[0], known.at(-1)];
  if (first === undefined || last === undefined) return contour.map(() => NO_SHIFT);
  return contour.map((point, index) => {
    if (step.has(start + index)) return shiftOf(index);
    const before = known.findLast((other) => other < index) ?? last;
    const after = known.find((other) => other > index) ?? first;
    const [from, to] = [contour[before] ?? point, contour[after] ?? point];
    const between = (axis: 'x' | 'y'): number =>
      shiftBetween(point[axis], {
        from: from[axis],
        to: to[axis],
        fromShift: shiftOf(before)[axis],
        toShift: shiftOf(after)[axis],
      });
    return { x: between('x'), y: between('y') };
  });
}

/** In proportion between two neighbours, and like the nearer one outside of them. */
function shiftBetween(
  value: number,
  between: { from: number; to: number; fromShift: number; toShift: number },
): number {
  const { from, to, fromShift, toShift } = between;
  if (from === to) return fromShift === toShift ? fromShift : 0;
  const share = (value - from) / (to - from);
  if (share <= 0) return fromShift;
  if (share >= 1) return toShift;
  return fromShift + share * (toShift - fromShift);
}

function sumOf(shifts: readonly Shift[]): Shift {
  return shifts.reduce((sum, { x, y }) => ({ x: sum.x + x, y: sum.y + y }), NO_SHIFT);
}

function readAdvances(tables: FontTables): number[] {
  const count = new ByteReader(bytesOf(tables, 'hhea'), 34).uint16();
  const table = tables.get('hmtx');
  if (table === undefined) throw new Error('The font has no widths.');
  // The container can store all widths together, and leave out what follows from the outlines.
  const reader = new ByteReader(table.bytes, table.isTransformed ? 1 : 0);
  return reader.list(count, () => {
    const advance = reader.uint16();
    if (!table.isTransformed) reader.position += 2;
    return advance;
  });
}

/** Numbers of the glyphs by code point. */
function readCharacters(cmap: Uint8Array): Map<number, number> {
  const reader = new ByteReader(cmap, 2);
  const tables = reader.list(reader.uint16(), () => {
    reader.position += 4;
    return reader.at(reader.uint32());
  });
  for (const table of tables) {
    if (table.uint16() === 4) return readSegments(table);
  }
  throw new Error('The font has no supported list of characters.');
}

function readSegments(table: ByteReader): Map<number, number> {
  table.position += 4;
  const count = table.uint16() / 2;
  table.position += 6;
  const ends = table.list(count, () => table.uint16());
  table.position += 2;
  const starts = table.list(count, () => table.uint16());
  const shifts = table.list(count, () => table.uint16());
  const ranges = table.list(count, () => ({ position: table.position, offset: table.uint16() }));
  const characters = new Map<number, number>();
  ends.forEach((end, segment) => {
    const [start = 0, shift = 0, range] = [starts[segment], shifts[segment], ranges[segment]];
    for (let code = start; code <= end && code !== 0xffff; code += 1) {
      const isListed = range !== undefined && range.offset !== 0;
      const listed = isListed
        ? table.at(range.position + range.offset + 2 * (code - start)).uint16()
        : code;
      const glyph = isListed && listed === 0 ? 0 : (listed + shift) & 0xffff;
      if (glyph !== 0) characters.set(code, glyph);
    }
  });
  return characters;
}

function bytesOf(tables: FontTables, name: string): Uint8Array {
  const table = tables.get(name);
  if (table === undefined || table.isTransformed) throw new Error(`The font lacks "${name}".`);
  return table.bytes;
}
