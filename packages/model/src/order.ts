import { limits } from './limits.ts';

const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const base = digits.length;
const wholeLength = 6;
const greatestWhole = base ** wholeLength - 1;
const middleWhole = Math.floor(base / 2) * base ** (wholeLength - 1);

/**
 * Six digits count the layers, further digits lie between two layers. A key never ends with a zero
 * after the sixth digit, because nothing would fit below it.
 */
export const orderPattern = /^[0-9A-Za-z]{6}(?:[0-9A-Za-z]{0,57}[1-9A-Za-z])?$/;

/**
 * Key between two neighbours, `null` stands for the open end. Without room for a key of valid length
 * it returns one of the neighbours, then the object id decides about the layer.
 */
export function orderBetween(below: string | null, above: string | null): string {
  for (const key of [below, above]) {
    if (key !== null && !orderPattern.test(key)) throw new RangeError('Invalid order key');
  }
  if (below !== null && above !== null) return between(below, above);
  if (below !== null) return onTopOf(below);
  if (above !== null) return beneath(above);
  return toWhole(middleWhole);
}

function onTopOf(below: string): string {
  const whole = wholeOf(below);
  return whole < greatestWhole ? toWhole(whole + 1) : fitting(midpoint(below, null), below);
}

function beneath(above: string): string {
  const whole = wholeOf(above);
  return whole > 0 ? toWhole(whole - 1) : between(toWhole(0), above);
}

function between(below: string, above: string): string {
  if (below > above) throw new RangeError('Order keys are swapped');
  return below === above ? below : fitting(midpoint(below, above), below);
}

function fitting(key: string, neighbour: string): string {
  return key.length > limits.orderCharacters ? neighbour : key;
}

/** Reads both keys as fractions and returns a short one between them. */
function midpoint(below: string, above: string | null): string {
  let key = '';
  let upper = above;
  for (let index = 0; ; index += 1) {
    const low = digitAt(below, index);
    const high = upper === null ? base : digitAt(upper, index);
    const middle = Math.floor((low + high) / 2);
    if (middle > low) return (key + digits.charAt(middle)).padEnd(wholeLength, '0');
    key += digits.charAt(low);
    if (high > low) upper = null;
  }
}

function digitAt(key: string, index: number): number {
  return index < key.length ? digits.indexOf(key.charAt(index)) : 0;
}

function wholeOf(key: string): number {
  return Array.from({ length: wholeLength }, (_, index) => digitAt(key, index)).reduce(
    (sum, digit) => sum * base + digit,
    0,
  );
}

function toWhole(value: number): string {
  let key = '';
  for (let rest = value; key.length < wholeLength; rest = Math.floor(rest / base)) {
    key = digits.charAt(rest % base) + key;
  }
  return key;
}
