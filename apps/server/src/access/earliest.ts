/** The first of several moments, or `null` if there is none. */
export function earliest(moments: readonly (Date | null)[]): Date | null {
  const known = moments.filter((moment) => moment !== null);
  return known.toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
}
