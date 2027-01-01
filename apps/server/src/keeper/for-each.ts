export interface Erased {
  readonly count: number;
  readonly failures: readonly unknown[];
}

/** One that fails does not keep the others from it. */
export async function forEach<T>(
  items: readonly T[],
  erase: (item: T) => Promise<number>,
): Promise<Erased> {
  let count = 0;
  const failures: unknown[] = [];
  for (const item of items) {
    try {
      count += await erase(item);
    } catch (failure) {
      failures.push(failure);
    }
  }
  return { count, failures };
}
