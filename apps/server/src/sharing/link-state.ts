import type { ShareLink } from '@zukumi/model/service';

interface LinkTimes {
  readonly expiresAt: Date;
  /** `null` for a link that somebody has used. */
  readonly unusedUntil: Date | null;
  readonly revokedAt: Date | null;
  readonly replacedAt: Date | null;
}

export function stateOf(
  { expiresAt, unusedUntil, revokedAt, replacedAt }: LinkTimes,
  now: Date,
): ShareLink['state'] {
  if (revokedAt !== null) return 'revoked';
  if (expiresAt <= now || (unusedUntil !== null && unusedUntil <= now)) return 'expired';
  return replacedAt === null ? 'active' : 'replaced';
}
