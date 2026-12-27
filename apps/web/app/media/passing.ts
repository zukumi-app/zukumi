import { failureCode, type FailureCode } from '../api/request';

const passing: readonly FailureCode[] = ['offline', 'rate_limited', 'signed_out', 'unavailable'];

/** Time until the next attempt, unless the connection comes back earlier. */
export const attemptPause = 10_000;

/** Whether the same request can succeed later without anybody doing anything about it. */
export function isPassing(code: FailureCode): boolean {
  return passing.includes(code);
}

const attempts = 3;

/** For work that nobody could take up again later. Repeats it while it only fails for the moment. */
export async function withPatience<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt === attempts || !isPassing(failureCode(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, attemptPause));
      // Nobody waits for it any more.
      if (signal.aborted) throw error;
    }
  }
}
