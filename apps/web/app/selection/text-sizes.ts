/** The sizes people choose from, four in a row. Dragging or typing can lead to any other whole one. */
const textSizes = [12, 14, 16, 18, 20, 26, 32, 36, 40, 56, 64] as const;

/** Paper and topics have less room, so their list ends earlier. */
export type LargestListed = 72 | 96;

export const leastTextSize = 8;
export const mostTextSize = 400;

export const listedSizes = (largest: LargestListed): readonly number[] => [...textSizes, largest];

/** The next size of the list, larger or smaller. `null` at its end. */
export function nextListedSize(size: number, by: 1 | -1, largest: LargestListed): number | null {
  const sizes = listedSizes(largest);
  const next = by > 0 ? sizes.find((each) => each > size) : sizes.findLast((each) => each < size);
  return next ?? null;
}

/** What people read for a size, always a whole number. */
export function readableSize<Missing extends null | undefined>(
  size: number | Missing,
): number | Missing {
  return typeof size === 'number' ? Math.round(size) : size;
}

/** Larger or smaller by so many, up to the limits. `null` if nothing changes or nobody knows from where. */
export function nextTextSize(size: number | undefined, by: number, most: number): number | null {
  if (size === undefined) return null;
  const next = (by > 0 ? Math.floor(size) : Math.ceil(size)) + by;
  const allowed = Math.min(most, Math.max(leastTextSize, next));
  return allowed === size ? null : allowed;
}

/** The whole number closest to what somebody has typed, `null` if no text can have this size. */
export function textSizeFrom(typed: string, most = mostTextSize): number | null {
  const digits = typed.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(digits)) return null;
  const size = Math.round(Number(digits));
  return size >= leastTextSize && size <= most ? size : null;
}
