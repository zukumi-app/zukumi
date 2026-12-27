import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';

/**
 * How many others can open a personal board right now, for boards in the query. `null` for boards of
 * a team and for readers who are guests. Follows the rule for rights, and a test compares the two.
 */
export function othersWithAccess(reader: Id, now: Date): RawBuilder<number | null> {
  const isValid = sql`
    link.board_id = board.id and link.revoked_at is null and link.expires_at > ${now}
  `;
  const accounts = sql`
    select board.owner_id as id
    union select account_id from board_access
      where board_id = board.id and access_right <> 'none'
    union select used.account_id from share_link_use as used
      join share_link as link on link.id = used.link_id
      where ${isValid} and not exists (
        select from board_access where board_id = board.id and account_id = used.account_id
      )
  `;
  const guests = sql`
    select guest.id from guest
      join share_link as link on link.id = guest.link_id
      join organization on organization.id = board.organization_id
      where ${isValid} and guest.removed_at is null and organization.allows_guests
  `;
  return sql<number | null>`case
    when board.owner_id is not null and (select role from account where id = ${reader}) <> 'guest'
    then (
      select count(*)::int from (
        select account.id from (${accounts}) as admitted
          join account on account.id = admitted.id and account.blocked_at is null
        union all ${guests}
      ) as somebody
      where somebody.id <> ${reader}
    )
  end`;
}
