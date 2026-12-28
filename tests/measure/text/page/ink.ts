/** Darkness of every pixel, row by row. */
export interface Ink {
  readonly width: number;
  readonly height: number;
  readonly values: Float64Array;
}

export interface Area {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export async function readInk(png: string): Promise<Ink> {
  const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas context for reading pixels.');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  const values = new Float64Array(image.width * image.height);
  for (let index = 0; index < values.length; index += 1) {
    const [red = 0, green = 0, blue = 0] = data.subarray(index * 4, index * 4 + 3);
    values[index] = 255 - (red + green + blue) / 3;
  }
  return { width: image.width, height: image.height, values };
}

export function inkWithin(ink: Ink, area: Area): number {
  return profile(ink, area, 'x').reduce((sum, value) => sum + value, 0);
}

/** Sums of darkness per column (`x`) or per row (`y`). */
function profile(ink: Ink, area: Area, axis: 'x' | 'y'): number[] {
  const left = Math.max(0, Math.floor(area.left));
  const top = Math.max(0, Math.floor(area.top));
  const right = Math.min(ink.width, Math.ceil(area.right));
  const bottom = Math.min(ink.height, Math.ceil(area.bottom));
  const sums = new Array<number>(axis === 'x' ? right - left : bottom - top).fill(0);
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const slot = axis === 'x' ? x - left : y - top;
      sums[slot] = (sums[slot] ?? 0) + (ink.values[y * ink.width + x] ?? 0);
    }
  }
  return sums;
}

const STEP = 0.05;

/**
 * Distance in device pixels by which the second image must move back to match the first. Looks no
 * farther than `reach`, because small lines of the same letters match again one line further.
 */
export function shiftBetween(
  first: Ink,
  second: Ink,
  {
    area,
    axis,
    reach: farthest,
  }: { readonly area: Area; readonly axis: 'x' | 'y'; readonly reach: number },
): number {
  const expected = profile(first, area, axis);
  const actual = profile(second, area, axis);
  let best = { shift: 0, difference: Number.POSITIVE_INFINITY };
  for (let step = -farthest / STEP; step <= farthest / STEP; step += 1) {
    const shift = step * STEP;
    let difference = 0;
    for (let index = farthest; index < expected.length - farthest; index += 1) {
      const position = index + shift;
      const before = Math.floor(position);
      const share = position - before;
      const value = (actual[before] ?? 0) * (1 - share) + (actual[before + 1] ?? 0) * share;
      difference += (value - (expected[index] ?? 0)) ** 2;
    }
    if (difference < best.difference) best = { shift, difference };
  }
  return best.shift;
}
