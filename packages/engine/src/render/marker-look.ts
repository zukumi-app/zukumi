import type { Theme } from '../contract.ts';
import type { ColorName } from '../kinds/draw-item.ts';
import type { Rgba } from './palette.ts';

/**
 * On bright ground a marker keeps light colours from being lighter than its own. On dark ground that
 * would show nothing, so there it shines with this share of its light. Each ground needs its own way,
 * because light that shows on a dark board would drown the dark letters on paper.
 */
export const markerShine: Readonly<Record<Theme, number>> = { light: 0, dark: 0.5 };

const onPaper: Readonly<Partial<Record<ColorName, ColorName>>> = {
  'marker-yellow': 'marker-paper-yellow',
  'marker-green': 'marker-paper-green',
  'marker-blue': 'marker-paper-blue',
  'marker-salmon': 'marker-paper-salmon',
  'marker-violet': 'marker-paper-violet',
};

/** The tone of a marker on bright ground, which the muted papers of a dark board need. */
export function toneOnPaper(marker: ColorName): ColorName {
  return onPaper[marker] ?? marker;
}

/** Shares of the channels in how bright a colour looks. */
export const brightness = { red: 0.2126, green: 0.7152, blue: 0.0722 } as const;
/** From here on ground counts as bright, on a scale from 0 to 1. */
export const BRIGHT = 0.4;
/** More of the ground has to be covered before it counts. */
export const LEAST_COVERING = 0.25;

/** Whether a filled area lets dark letters stand out. Null if it hides too little to matter. */
export function isBrightGround([red, green, blue, alpha]: Rgba, opacity: number): boolean | null {
  const covering = alpha * opacity;
  if (covering < LEAST_COVERING) return null;
  const light = brightness.red * red + brightness.green * green + brightness.blue * blue;
  return light * covering > BRIGHT;
}
