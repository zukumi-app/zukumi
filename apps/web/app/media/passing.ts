import type { FailureCode } from '../api/request';

const passing: readonly FailureCode[] = [
  'offline',
  'rate_limited',
  'signed_out',
  'timed_out',
  'unavailable',
];

/** Time until the next attempt, unless the connection comes back earlier. */
export const attemptPause = 10_000;

/** Whether the same request can succeed later without anybody doing anything about it. */
export function isPassing(code: FailureCode): boolean {
  return passing.includes(code);
}
