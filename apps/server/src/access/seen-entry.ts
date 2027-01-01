import type { Right } from '@zukumi/model';
import type { EntrySeen } from '@zukumi/model/service';
import { ProblemException } from '../http/problem.ts';

/**
 * Refuses a change based on an entry that somebody else has changed since, so that nobody lifts a ban
 * they do not know of. Needs the lock under which entries change. `null` stands for no entry.
 */
export function requireSeenEntry(
  { before }: EntrySeen,
  stored: Right | null,
  wanted: Right | null,
): void {
  // The same request can arrive twice.
  if (before === undefined || stored === wanted) return;
  if (before !== (stored ?? 'no_entry')) throw new ProblemException('version_mismatch');
}
