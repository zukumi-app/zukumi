export const isSameChoice = (first: readonly string[], second: readonly string[]): boolean =>
  first.join() === second.join();

/** Moves a tool by one place. */
export function moved(tools: readonly string[], name: string, by: 1 | -1): string[] {
  const index = tools.indexOf(name);
  const target = index + by;
  if (index < 0 || target < 0 || target >= tools.length) return [...tools];
  return tools.toSpliced(index, 1).toSpliced(target, 0, name);
}
