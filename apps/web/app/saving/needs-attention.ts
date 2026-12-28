import type { SessionState } from '~/connection/session-contract';

/** Whether there is something about saving that only the person can decide. */
export function needsAttention({
  keptTexts,
  overruled,
  undecided,
  lateNotes,
}: SessionState): boolean {
  return [keptTexts, overruled, undecided, lateNotes].some(({ length }) => length > 0);
}
