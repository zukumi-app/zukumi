import type { Curl } from '../kinds/curl.ts';

/** How a bent sheet looks. Every output draws it with the same numbers. */
export interface PaperLook {
  /** Limits of the light, as factors on the colour of the paper. */
  readonly darkest: number;
  readonly lightest: number;
  /** Exponent of the height: the larger, the closer to the lower edge the sheet begins to bend. */
  readonly bend: number;
  /** How far a corner moves up at most, as a share of the height of the sheet. */
  readonly rise: number;
  /** Offset, softness and strength of the shadow where the sheet stands off furthest. */
  readonly shadowReach: number;
  readonly shadowSoftness: number;
  readonly shadowStrength: number;
}

/** What every sheet has, bent or not. Board units at scale 1. */
export const sheetLook = {
  radius: 3,
  /** Height of the darker stripe where it sticks. */
  edge: 9,
  /** Softness of the shadow in the hand, in CSS pixels. */
  farShadow: 30,
  /** CSS pixels. On narrower sheets nobody would see that they are bent. */
  smallestRaised: 24,
} as const;

/** Text in the darker places still has a contrast of 4.5 to 1. */
export const paperLook: PaperLook = {
  darkest: 0.92,
  lightest: 1.06,
  bend: 2.5,
  rise: 0.05,
  shadowReach: 13,
  shadowSoftness: 18,
  shadowStrength: 2,
};

/**
 * Height above the board from 0 to 1. Both places run from 0 to 1, from the left and the top. The
 * corners bend more than the middle, so the lower edge is curved.
 */
export function heightAt({ left, right }: Curl, u: number, v: number, look: PaperLook): number {
  return (left * (1 - u) ** 2 + right * u ** 2) * v ** look.bend;
}

/**
 * Factor on the colour of the paper. Between the adhesive edge and the lower edge lies a hollow that
 * gets less light, the raised edge gets more.
 */
export function lightAt({ left, right }: Curl, u: number, v: number, look: PaperLook): number {
  const raised = v ** look.bend;
  const hollow = 4 * v * (1 - v) * (1 - raised);
  const change = (look.lightest - 1) * raised - (1 - look.darkest) * hollow;
  return 1 + (left + (right - left) * u) * change;
}
