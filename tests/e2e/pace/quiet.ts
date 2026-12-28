import { availableParallelism, loadavg } from 'node:os';

const pauseMs = 10_000;
const tries = 60;

/** Waits until the machine has nothing else to do. Times of a busy one would say nothing. */
export async function untilQuiet(
  loadNow: () => number,
  limit: number,
  pause: () => Promise<void>,
): Promise<void> {
  for (let left = tries; left > 0; left -= 1) {
    if (loadNow() < limit) return;
    await pause();
  }
  throw new Error(`The machine is busy, load ${loadNow().toFixed(1)} instead of ${String(limit)}`);
}

export default async function setup(): Promise<void> {
  await untilQuiet(
    () => loadavg()[0] ?? Infinity,
    availableParallelism(),
    () =>
      new Promise((resolve) => {
        setTimeout(resolve, pauseMs);
      }),
  );
}
