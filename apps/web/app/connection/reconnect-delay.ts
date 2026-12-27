const first = 400;
const longest = 10_000;

/** Doubles with every attempt. The random share keeps many browsers from returning together. */
export function reconnectDelay(attempt: number, random: number): number {
  const delay = Math.min(longest, first * 2 ** attempt);
  return delay * (0.5 + random / 2);
}
