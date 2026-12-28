import { ByteReader } from './byte-reader.ts';

/** How far the numbered points move at the chosen weight. */
export type Shifts = ReadonlyMap<number, Shift>;

export interface Shift {
  readonly x: number;
  readonly y: number;
}

/** What one step of the design adds. Without a list of points it moves all of them. */
interface Variation {
  readonly strength: number;
  readonly shifts: Shifts;
}

const HAS_OWN_PEAK = 0x8000;
const HAS_REGION = 0x4000;
const HAS_OWN_POINTS = 0x2000;
const INDEX = 0x0fff;
const HAS_SHARED_POINTS = 0x8000;
const HAS_LONG_OFFSETS = 0x1;

/** Place of a weight between the lightest, the default and the heaviest one, from -1 to 1. */
export function weightPosition(weight: number, fvar: Uint8Array, avar?: Uint8Array): number {
  const reader = new ByteReader(fvar, 4);
  const start = reader.uint16();
  const count = reader.at(8).uint16();
  const axis = reader.at(start);
  if (count !== 1 || axis.tag() !== 'wght') throw new Error('The weight has to be the only axis.');
  const [lightest, usual, heaviest] = [axis.fixed(), axis.fixed(), axis.fixed()];
  if (weight < lightest || weight > heaviest) throw new RangeError('The font has no such weight.');
  const position =
    weight < usual
      ? (weight - usual) / (usual - lightest)
      : (weight - usual) / (heaviest === usual ? 1 : heaviest - usual);
  return avar === undefined ? position : adjusted(position, new ByteReader(avar, 8));
}

/** The font can place its weights unevenly. */
function adjusted(position: number, reader: ByteReader): number {
  const steps = reader.list(reader.uint16(), () => ({
    from: reader.fraction(),
    to: reader.fraction(),
  }));
  const next = steps.findIndex(({ from }) => from >= position);
  const [before, after] = [steps[next - 1], steps[next]];
  if (after === undefined || after.from === position || before === undefined) {
    return after?.to ?? position;
  }
  const share = (position - before.from) / (after.from - before.from);
  return before.to + share * (after.to - before.to);
}

/** The shifts of every glyph for one place on the axis. */
export class Variations {
  readonly #position: number;
  readonly #reader: ByteReader;
  readonly #sharedPeaks: readonly number[];
  readonly #starts: readonly number[];

  constructor(gvar: Uint8Array, position: number) {
    const reader = new ByteReader(gvar, 4);
    const axes = reader.uint16();
    if (axes !== 1) throw new Error('The weight has to be the only axis.');
    const sharedCount = reader.uint16();
    const shared = reader.at(reader.uint32());
    const glyphs = reader.uint16();
    const flags = reader.uint16();
    const start = reader.uint32();
    this.#position = position;
    this.#reader = reader;
    this.#sharedPeaks = shared.list(sharedCount, () => shared.fraction());
    this.#starts = reader.list(
      glyphs + 1,
      () => start + ((flags & HAS_LONG_OFFSETS) !== 0 ? reader.uint32() : reader.uint16() * 2),
    );
  }

  /** One list for each step of the design that counts here. The steps add up. */
  shiftsOf(glyph: number, points: number): Shifts[] {
    const start = this.#starts[glyph] ?? 0;
    if (start === (this.#starts[glyph + 1] ?? 0)) return [];
    return this.#read(start, points).flatMap(({ strength, shifts }) =>
      strength === 0
        ? []
        : new Map([...shifts].map(([point, { x, y }]) => [point, times({ x, y }, strength)])),
    );
  }

  #read(start: number, points: number): Variation[] {
    const headers = this.#reader.at(start);
    const count = headers.uint16();
    const data = headers.at(start + headers.uint16());
    const sharedPoints = (count & HAS_SHARED_POINTS) !== 0 ? readPoints(data) : null;
    return headers.list(count & INDEX, () => {
      const length = headers.uint16();
      const tuple = headers.uint16();
      const peak =
        (tuple & HAS_OWN_PEAK) !== 0 ? headers.fraction() : (this.#sharedPeaks[tuple & INDEX] ?? 0);
      const region =
        (tuple & HAS_REGION) !== 0
          ? { from: headers.fraction(), to: headers.fraction() }
          : { from: Math.min(peak, 0), to: Math.max(peak, 0) };
      const own = data.at(data.position);
      data.position += length;
      const listed = ((tuple & HAS_OWN_POINTS) !== 0 ? readPoints(own) : sharedPoints) ?? null;
      const numbers = listed ?? Array.from({ length: points }, (_, index) => index);
      const xs = readShifts(own, numbers.length);
      const ys = readShifts(own, numbers.length);
      return {
        strength: strengthAt(this.#position, peak, region),
        shifts: new Map(
          numbers.map((point, index) => [point, { x: xs[index] ?? 0, y: ys[index] ?? 0 }]),
        ),
      };
    });
  }
}

/** Rises towards the peak and falls after it. */
function strengthAt(position: number, peak: number, region: { from: number; to: number }): number {
  if (peak === 0 || position === peak) return 1;
  if (position <= region.from || position >= region.to) return 0;
  return position < peak
    ? (position - region.from) / (peak - region.from)
    : (region.to - position) / (region.to - peak);
}

/** Null stands for all points. */
function readPoints(reader: ByteReader): number[] | null {
  const first = reader.uint8();
  if (first === 0) return null;
  const count = first < 0x80 ? first : ((first & 0x7f) << 8) + reader.uint8();
  const points: number[] = [];
  let point = 0;
  while (points.length < count) {
    const control = reader.uint8();
    for (let rest = control & 0x7f; rest >= 0; rest -= 1) {
      point += (control & 0x80) !== 0 ? reader.uint16() : reader.uint8();
      points.push(point);
    }
  }
  return points;
}

function readShifts(reader: ByteReader, count: number): number[] {
  const shifts: number[] = [];
  while (shifts.length < count) {
    const control = reader.uint8();
    for (let rest = control & 0x3f; rest >= 0; rest -= 1) {
      if ((control & 0x80) !== 0) shifts.push(0);
      else shifts.push((control & 0x40) !== 0 ? reader.int16() : reader.int8());
    }
  }
  return shifts;
}

function times({ x, y }: Shift, factor: number): Shift {
  return { x: x * factor, y: y * factor };
}
