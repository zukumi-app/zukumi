/** Values of the source of chance. */
const range = 2 ** 32;

/** A whole number from 0 up to the limit, which itself is left out. Every one is equally likely. */
function randomBelow(limit: number): number {
  const values = new Uint32Array(1);
  // The remainder of the range would make the first numbers more likely.
  const end = range - (range % limit);
  let value: number;
  do [value = 0] = crypto.getRandomValues(values);
  while (value >= end);
  return value % limit;
}

/** Every order is equally likely. */
export function shuffled<T>(
  items: readonly T[],
  chooseBelow: (limit: number) => number = randomBelow,
): T[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last -= 1) {
    swap(result, last, chooseBelow(last + 1));
  }
  return result;
}

function swap(items: unknown[], first: number, second: number): void {
  [items[first], items[second]] = [items[second], items[first]];
}
