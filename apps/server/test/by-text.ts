/** Order of what is only sorted so that two lists can be compared. */
export function byText(one: unknown, other: unknown): number {
  const [first, second] = [String(one), String(other)];
  if (first === second) return 0;
  return first < second ? -1 : 1;
}
