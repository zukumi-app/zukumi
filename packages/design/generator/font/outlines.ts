import { ByteReader } from './byte-reader.ts';
import type { FontTable } from './woff2.ts';

export interface OutlinePoint {
  readonly x: number;
  readonly y: number;
  /** Otherwise it bends the line towards itself. */
  readonly isOnLine: boolean;
}

export interface Component {
  readonly glyph: number;
  readonly x: number;
  readonly y: number;
  /** How it is scaled and turned before it is moved: xx, xy, yx, yy. */
  readonly matrix: readonly [number, number, number, number];
}

export type Outline =
  | { readonly type: 'simple'; readonly contours: readonly (readonly OutlinePoint[])[] }
  | { readonly type: 'composite'; readonly components: readonly Component[] };

const COMPOSITE = -1;
/** Flags of a component. */
const HAS_WORDS = 0x1;
const HAS_OFFSETS = 0x2;
const HAS_SCALE = 0x8;
const HAS_MORE = 0x20;
const HAS_TWO_SCALES = 0x40;
const HAS_MATRIX = 0x80;
const HAS_INSTRUCTIONS = 0x100;

/** The container stores equal parts of all outlines together, so there is one reader for each. */
interface Streams {
  readonly contours: ByteReader;
  readonly points: ByteReader;
  readonly flags: ByteReader;
  readonly glyphs: ByteReader;
  readonly composites: ByteReader;
}

/** All outlines of a font at its default weight. */
export function readOutlines({ bytes, isTransformed }: FontTable): Outline[] {
  if (!isTransformed) throw new Error('Only fonts with transformed outlines are supported.');
  const header = new ByteReader(bytes, 4);
  const count = header.uint16();
  header.position += 2;
  const lengths = header.list(7, () => header.uint32());
  const starts = lengths.map((_, index) =>
    lengths.slice(0, index).reduce((sum, length) => sum + length, header.position),
  );
  const [contours, points, flags, glyphs, composites] = starts.map((start) => header.at(start));
  if (
    contours === undefined ||
    points === undefined ||
    flags === undefined ||
    glyphs === undefined ||
    composites === undefined
  ) {
    throw new Error('The outlines are incomplete.');
  }
  const streams = { contours, points, flags, glyphs, composites };
  return header.list(count, () => readOutline(streams));
}

function readOutline(streams: Streams): Outline {
  const count = streams.contours.int16();
  if (count === COMPOSITE) return readComposite(streams);
  const sizes = streams.points.list(count, () => readShort(streams.points));
  let x = 0;
  let y = 0;
  const contours = sizes.map((size) =>
    streams.flags.list(size, (): OutlinePoint => {
      const flag = streams.flags.uint8();
      const [dx, dy] = readStep(flag & 0x7f, streams.glyphs);
      x += dx;
      y += dy;
      return { x, y, isOnLine: flag < 0x80 };
    }),
  );
  // The length of the hinting, which nobody needs here.
  if (count > 0) readShort(streams.glyphs);
  return { type: 'simple', contours };
}

/** The distance to the next point. The flag says how many bytes it takes and how they are used. */
function readStep(flag: number, reader: ByteReader): readonly [number, number] {
  const signed = (bit: number, value: number): number =>
    ((flag >> bit) & 1) === 1 ? value : -value;
  const first = reader.uint8();
  if (flag < 10) return [0, signed(0, ((flag & 14) << 7) + first)];
  if (flag < 20) return [signed(0, (((flag - 10) & 14) << 7) + first), 0];
  if (flag < 84) {
    const rest = flag - 20;
    return [
      signed(0, 1 + (rest & 0x30) + (first >> 4)),
      signed(1, 1 + ((rest & 0x0c) << 2) + (first & 0x0f)),
    ];
  }
  const second = reader.uint8();
  if (flag < 120) {
    const rest = flag - 84;
    return [
      signed(0, 1 + (Math.floor(rest / 12) << 8) + first),
      signed(1, 1 + (((rest % 12) >> 2) << 8) + second),
    ];
  }
  const third = reader.uint8();
  if (flag < 124) {
    return [signed(0, (first << 4) + (second >> 4)), signed(1, ((second & 0x0f) << 8) + third)];
  }
  return [signed(0, (first << 8) + second), signed(1, (third << 8) + reader.uint8())];
}

function readOffset(flags: number, composites: Streams['composites']): number {
  return (flags & HAS_WORDS) !== 0 ? composites.int16() : composites.int8();
}

function readComposite({ composites, glyphs }: Streams): Outline {
  const components: Component[] = [];
  let flags: number;
  do {
    flags = composites.uint16();
    const glyph = composites.uint16();
    if ((flags & HAS_OFFSETS) === 0) throw new Error('Parts of a glyph need an offset.');
    const x = readOffset(flags, composites);
    const y = readOffset(flags, composites);
    components.push({ glyph, x, y, matrix: readMatrix(flags, composites) });
  } while ((flags & HAS_MORE) !== 0);
  if ((flags & HAS_INSTRUCTIONS) !== 0) readShort(glyphs);
  return { type: 'composite', components };
}

function readMatrix(flags: number, reader: ByteReader): Component['matrix'] {
  if ((flags & HAS_SCALE) !== 0) {
    const scale = reader.fraction();
    return [scale, 0, 0, scale];
  }
  if ((flags & HAS_TWO_SCALES) !== 0) return [reader.fraction(), 0, 0, reader.fraction()];
  if ((flags & HAS_MATRIX) !== 0) {
    return [reader.fraction(), reader.fraction(), reader.fraction(), reader.fraction()];
  }
  return [1, 0, 0, 1];
}

/** One byte for most numbers, and up to three for larger ones. */
function readShort(reader: ByteReader): number {
  const code = reader.uint8();
  if (code === 253) return reader.uint16();
  if (code === 254) return reader.uint8() + 2 * 253;
  if (code === 255) return reader.uint8() + 253;
  return code;
}
