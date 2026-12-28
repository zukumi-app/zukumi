import type { ShareLink } from '@zukumi/model/service';

interface LinkTimes {
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly replacedAt: Date | null;
}

export function stateOf(
  { expiresAt, revokedAt, replacedAt }: LinkTimes,
  now: Date,
): ShareLink['state'] {
  if (revokedAt !== null) return 'revoked';
  if (expiresAt <= now) return 'expired';
  return replacedAt === null ? 'active' : 'replaced';
}
