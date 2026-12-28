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
