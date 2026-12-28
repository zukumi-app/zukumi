const batchSize = 50;

/** Repeats a request without opening more connections at once than the system accepts. */
export async function repeat<T>(
  times: number,
  request: (index: number) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  while (results.length < times) {
    const size = Math.min(batchSize, times - results.length);
    const start = results.length;
    results.push(
      ...(await Promise.all(Array.from(Array(size).keys(), (index) => request(start + index)))),
    );
  }
  return results;
}
