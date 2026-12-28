import type { Id } from '@zukumi/model';
import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely';

/** A reason opens a board for editing at most. */
function hasGivenReason(person: Id | RawBuilder<Id>, now: Date): RawBuilder<unknown> {
  return sql`exists (
    select from admin_visit
    where board_id = board.id and account_id = ${person} and until > ${now}
  )`;
}

/**
 * The rule for the right to a board as a condition for lists, for boards in the query. A test compares
 * it with the rule itself. Boards for which the administration owes a reason are left out.
 */
export function hasRight(
  person: Id | RawBuilder<Id>,
  needed: 'view' | 'full',
  hasLink: Expression<SqlBool>,
  now: Date,
): Expression<SqlBool> {
  const entry = sql`coalesce(
    (select access_right from board_access where board_id = board.id and account_id = ${person}),
    (select access_right from project_access
      where project_id = board.project_id and account_id = ${person})
  )`;
  const role = sql`(select role from account where id = ${person})`;
  const teamRole = sql`(
    select role from team_member where team_id = board.team_id and account_id = ${person}
  )`;
  const isVisiting = needed === 'full' ? sql`false` : hasGivenReason(person, now);
  const isAdministration = sql`(board.team_id is not null and ${role} in ('owner', 'admin'))`;
  const needsNoReason = sql`(
    ${teamRole} is not null or coalesce(${entry} <> 'none', false) or ${isVisiting}
  )`;
  const hasRole = sql`(
    coalesce(board.owner_id = ${person}, false)
    or coalesce(${teamRole} in ('owner', 'admin'), false)
    or (${isAdministration} and ${needsNoReason})
  )`;
  if (needed === 'full') {
    return sql<SqlBool>`(
      coalesce(${role}, 'guest') <> 'guest'
      and (
        ${hasRole}
        or case
          when ${teamRole} = 'guest' then false
          when ${entry} is not null then ${entry} = 'full'
          else coalesce(${teamRole} = 'member' and board.member_default = 'full', false)
        end
      )
    )`;
  }
  return sql<SqlBool>`(
    ${hasRole}
    or case
      when ${isAdministration} then false
      when ${entry} is not null then ${entry} <> 'none'
      else coalesce(${teamRole} = 'member' and board.member_default <> 'none', false) or ${hasLink}
    end
  )`;
}
