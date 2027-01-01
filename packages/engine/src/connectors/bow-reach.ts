/** Between a thin line and its bow, enough to be seen from afar. */
const CLEARANCE = 6;
/** A wider line below does not make the bow any larger. */
const WIDEST_BELOW = 8;

/** How far a bow over a line of the lower width reaches to every side. */
export function reachOver(own: number, below: number): number {
  return CLEARANCE + own + Math.min(below, WIDEST_BELOW) / 2;
}

/** The highest bow that a line of this width can make. */
export function highestBow(strokeWidth: number): number {
  return reachOver(strokeWidth, WIDEST_BELOW) + strokeWidth / 2;
}
