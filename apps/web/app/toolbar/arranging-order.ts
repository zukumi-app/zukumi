/** CSS pixels a tool has to be pulled across the bar before it comes off. */
const releaseDistance = 64;

/** Part of the way a tool follows before that, which feels like resistance. */
const give = 0.3;

export const comesOff = (across: number): boolean => Math.abs(across) >= releaseDistance;

/** How far a tool follows the pointer across the bar. One that has to stay never comes off. */
export function followed(across: number, mayLeave: boolean): number {
  return mayLeave && comesOff(across) ? across : across * give;
}

/** The place among the others, by their centres along the bar. */
export function placeAt(center: number, others: readonly number[]): number {
  return others.filter((other) => other < center).length;
}

/** How far a tool makes room, in widths of the one that is dragged. */
export function shiftOf(index: number, from: number, to: number): -1 | 0 | 1 {
  if (index > from && index <= to) return -1;
  return index < from && index >= to ? 1 : 0;
}

/** Moves a tool among those that show. All others of the choice keep their places. */
export function arranged(
  chosen: readonly string[],
  shown: readonly string[],
  name: string,
  place: number,
): string[] {
  const order = shown.filter((other) => other !== name).toSpliced(place, 0, name);
  const next = order.values();
  return chosen.map((other) => (shown.includes(other) ? (next.next().value ?? other) : other));
}
