import type { Theme } from '../contract.ts';

export interface MarkerLook {
  /** How strongly it keeps light colours from being lighter than its own, from 0 to 1. */
  readonly darkening: number;
  /** Share of its own light that remains where the board is darker. */
  readonly shine: number;
}

/** Writing stays readable under every colour, on the board as well as on all papers. */
export const markerLook: Readonly<Record<Theme, MarkerLook>> = {
  light: { darkening: 1, shine: 0 },
  dark: { darkening: 0.7, shine: 0.28 },
};
