import { failureCode } from '../api/request';
import { attemptPause, isPassing } from './passing';

const attempts = 3;

/** For work that nobody could take up again later. Repeats it while it only fails for the moment. */
export async function withPatience<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt === attempts || !isPassing(failureCode(error))) throw error;
      await new Promise((resolve) => {
        setTimeout(resolve, attemptPause);
      });
      // Nobody waits for it any more.
      if (signal.aborted) throw error;
    }
  }
}
