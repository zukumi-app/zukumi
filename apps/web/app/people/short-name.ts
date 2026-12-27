const wordsOf = (name: string): string[] => name.split(/\s+/).filter((word) => word !== '');

/**
 * The first name, with the initial of the last one if somebody else has the same first name, or with
 * all of it if that does not tell them apart either.
 */
export function shortName(name: string, others: Iterable<string>): string {
  const [first = name, ...rest] = wordsOf(name);
  const last = rest.at(-1);
  const [initial = ''] = last ?? '';
  const twins = [...others].filter((other) => other !== name && wordsOf(other)[0] === first);
  if (last === undefined || twins.length === 0) return first;
  const isAmbiguous = twins.some((twin) => wordsOf(twin).at(-1)?.startsWith(initial) === true);
  return isAmbiguous ? `${first} ${last}` : `${first} ${initial}.`;
}
