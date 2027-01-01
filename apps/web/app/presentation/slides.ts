import type { Id } from '@zukumi/model';

/** A frame of the board, in the order of the list of frames. */
export interface Slide {
  readonly id: Id;
  readonly name: string;
}

/**
 * The slide to go to, `undefined` at both ends. If the present one is gone, the others have moved up
 * to its place.
 */
export function slideAfter(
  slides: readonly Slide[],
  present: Id | null,
  step: 1 | -1,
  lastPlace: number,
): Slide | undefined {
  const index = slides.findIndex(({ id }) => id === present);
  if (index !== -1) return slides[index + step];
  // Others before it may be gone as well.
  const place = Math.min(lastPlace, slides.length);
  return slides[step === 1 ? place : place - 1];
}
