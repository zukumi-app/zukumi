/** From here on a title grows with the board. Further out it keeps its 16 pixels on the screen. */
const LEAST_ZOOM = 1;
const MOST = 8;
/** Titles grow in steps of about a fifth, so that not every change of the zoom draws them anew. */
const STEPS_PER_DOUBLING = 4;

/** How much larger than its size a title is drawn, so that it can be read from afar. */
export function titleScaleAt(zoom: number): number {
  if (zoom >= LEAST_ZOOM) return 1;
  const step = Math.ceil(Math.log2(LEAST_ZOOM / zoom) * STEPS_PER_DOUBLING);
  return Math.min(MOST, 2 ** (step / STEPS_PER_DOUBLING));
}
