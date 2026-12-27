/// <reference lib="esnext.typedarrays" />
import { type Base64, type Point } from './base.ts';

/** A place of the pen. The pressure runs from 0 to 1. */
export interface StrokePoint extends Point {
  readonly pressure: number;
}

/** The first place has two long numbers, every other one the distance to its predecessor. */
const firstBytes = 9;
const nextBytes = 5;
/** Places are saved in eighths of a unit. */
const steps = 8;
const farthestStep = 32_767;
const pressures = 255;
const mostPoints = 10_000;

/** Bytes for places relative to a corner. Long straight lines get places in between. */
export function encodeStroke(points: readonly StrokePoint[], corner: Point): Base64 {
  const places = points.map(({ x, y, pressure }) => ({
    x: Math.round((x - corner.x) * steps),
    y: Math.round((y - corner.y) * steps),
    pressure: Math.round(Math.min(1, Math.max(0, pressure)) * pressures),
  }));
  const [first, ...others] = places;
  if (first === undefined) throw new RangeError('A stroke needs a place');
  const all = [first];
  let last = first;
  for (const place of others) {
    const parts = Math.ceil(
      Math.max(Math.abs(place.x - last.x), Math.abs(place.y - last.y)) / farthestStep,
    );
    for (let part = 1; part < parts; part += 1) all.push(between(last, place, part / parts));
    all.push(place);
    last = place;
  }
  const view = new DataView(new ArrayBuffer(firstBytes + nextBytes * (all.length - 1)));
  view.setInt32(0, first.x);
  view.setInt32(4, first.y);
  view.setUint8(8, first.pressure);
  all.slice(1).forEach(({ x, y, pressure }, index) => {
    const before = all[index] ?? first;
    const offset = firstBytes + index * nextBytes;
    view.setInt16(offset, x - before.x);
    view.setInt16(offset + 2, y - before.y);
    view.setUint8(offset + 4, pressure);
  });
  return new Uint8Array(view.buffer).toBase64();
}

export function decodeStroke(points: Base64): StrokePoint[] {
  const bytes = Uint8Array.fromBase64(points);
  const view = new DataView(bytes.buffer);
  let place = { x: view.getInt32(0), y: view.getInt32(4) };
  const found = [placeOf(place, view.getUint8(8))];
  for (let offset = firstBytes; offset < bytes.length; offset += nextBytes) {
    place = { x: place.x + view.getInt16(offset), y: place.y + view.getInt16(offset + 2) };
    found.push(placeOf(place, view.getUint8(offset + 4)));
  }
  return found;
}

/** Whether it is a stroke whose outermost places touch the corner. Any text may be asked about. */
export function isStroke(points: string): boolean {
  const length = lengthInBytes(points);
  if (length === null) return false;
  const others = (length - firstBytes) / nextBytes;
  if (!Number.isInteger(others) || others < 0 || others >= mostPoints) return false;
  const places = decodeStroke(points);
  return least(places, 'x') === 0 && least(places, 'y') === 0;
}

/** `null` for anything but Base64. */
function lengthInBytes(points: string): number | null {
  try {
    return Uint8Array.fromBase64(points).length;
  } catch {
    return null;
  }
}

/** Size of the line without its width. Asked for so often that no list of places is made for it. */
export function boundsOfStroke(points: Base64): { width: number; height: number } {
  const bytes = Uint8Array.fromBase64(points);
  const view = new DataView(bytes.buffer);
  let [x, y] = [view.getInt32(0), view.getInt32(4)];
  let [width, height] = [Math.max(0, x), Math.max(0, y)];
  for (let offset = firstBytes; offset < bytes.length; offset += nextBytes) {
    x += view.getInt16(offset);
    y += view.getInt16(offset + 2);
    width = Math.max(width, x);
    height = Math.max(height, y);
  }
  return { width: width / steps, height: height / steps };
}

function least(places: readonly StrokePoint[], axis: 'x' | 'y'): number {
  return places.reduce((found, place) => Math.min(found, place[axis]), Infinity);
}

function placeOf({ x, y }: Point, pressure: number): StrokePoint {
  return { x: x / steps, y: y / steps, pressure: pressure / pressures };
}

function between(start: StrokePoint, end: StrokePoint, share: number): StrokePoint {
  const part = (from: number, to: number): number => Math.round(from + (to - from) * share);
  return {
    x: part(start.x, end.x),
    y: part(start.y, end.y),
    pressure: part(start.pressure, end.pressure),
  };
}
