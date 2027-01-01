import type { Outline } from './kinds/draw-item.ts';

export type DashedStyle = Exclude<Outline['style'], 'solid'>;

/** How the shaders tell the patterns apart. */
export const patternNumber = { dashed: 1, dotted: 2, dash_dotted: 3 } as const;

/** Length of one period, in widths of the line. */
export const periodLength = { dashed: 6, dotted: 2.5, dash_dotted: 9 } as const;

/** Share of a dash in its period. Round dots have no length of their own. */
export const dashShare = { dashed: 0.6, dotted: 0, dash_dotted: 0.56 } as const;

/** Share of the dot between two dashes, about as long as the line is wide. */
export const DOT_SHARE = 0.11;
