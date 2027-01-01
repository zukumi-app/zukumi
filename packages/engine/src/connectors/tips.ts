import type { ConnectorProps } from '@zukumi/model';

/** Length of a tip on a line without width, and what every unit of width adds. */
const TIP_LENGTH = 8;
const TIP_GROWTH = 2;

export function tipLengthOf(strokeWidth: number): number {
  return TIP_LENGTH + TIP_GROWTH * strokeWidth;
}

/** How much of the line belongs to its tip, 0 without one. */
export function lengthOfTip(tip: ConnectorProps['endTip'], strokeWidth: number): number {
  return tip === 'none' ? 0 : tipLengthOf(strokeWidth);
}
