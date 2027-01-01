import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';

/** The session may have been good when the request began. Guests have no account. */
export function isNotBlocked(person: Id): RawBuilder<boolean> {
  return sql<boolean>`not exists (
    select from account where id = ${person}::uuid and blocked_at is not null
  )`;
}
