import type { TextPlace } from './kind-view.ts';

/** For kinds without any text. Nobody asks for its place, because there is no field to ask for. */
export function noText(): TextPlace {
  throw new Error('Objects of this kind have no text.');
}
