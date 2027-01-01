import type { ShareLink } from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';

interface LinkTimes {
  readonly expiresAt: Date;
  /** `null` for a link that somebody has used. */
  readonly unusedUntil: Date | null;
  readonly revokedAt: Date | null;
  readonly replacedAt: Date | null;
}

/** When a link of the query expires. One that nobody has used does so earlier. */
export function endOf(link: string): RawBuilder<Date> {
  return sql<Date>`least(${sql.ref(`${link}.expires_at`)}, ${sql.ref(`${link}.unused_until`)})`;
}

export function stateOf(
  { expiresAt, unusedUntil, revokedAt, replacedAt }: LinkTimes,
  now: Date,
): ShareLink['state'] {
  if (revokedAt !== null) return 'revoked';
  if (expiresAt <= now || (unusedUntil !== null && unusedUntil <= now)) return 'expired';
  return replacedAt === null ? 'active' : 'replaced';
}
