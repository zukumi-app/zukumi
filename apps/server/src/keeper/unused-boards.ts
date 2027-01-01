import { sql, type RawBuilder } from 'kysely';
import type { Database } from '../database/database.ts';

/**
 * Tells the owners of boards that nobody has used for 24 months, and puts the boards into the trash
 * 90 days later. Returns how many went there. Only the month of the last use is known, so the period
 * starts with its end.
 */
export async function discardUnusedBoards(
  database: Database,
  now: Date,
  atMost: number,
): Promise<number> {
  await forgetNoticesOfUsedBoards(database);
  while ((await tellOwners(database, now, atMost)) >= atMost);
  const isDue = sql<boolean>`
    trashed_at is null
      and unused_notice_at <= ${now}::timestamptz - interval '90 days'
      and ${isUnused(now)}
  `;
  const { numAffectedRows } = await sql`
    update board set
      trashed_at = ${now}::timestamptz,
      -- Whoever brings it back is told again before it goes the next time.
      unused_notice_at = null,
      version = version + 1,
      access_version = access_version + 1
    where id in (select id from board where ${isDue} limit ${atMost})
      -- Checked again, because somebody may open the board at this moment.
      and ${isDue}
  `.execute(database);
  return Number(numAffectedRows);
}

/** Otherwise the board would go without a new notice when it is unused the next time. */
async function forgetNoticesOfUsedBoards(database: Database): Promise<void> {
  await sql`
    update board set unused_notice_at = null
    where last_used_month >= date_trunc('month', unused_notice_at at time zone 'UTC')
  `.execute(database);
}

/**
 * All owners of the team for its boards. One without anybody to tell stays where it is. Returns for
 * how many boards.
 */
async function tellOwners(database: Database, now: Date, atMost: number): Promise<number> {
  const { numAffectedRows } = await sql`
    with due as (
      select id, owner_id, team_id from board
      where trashed_at is null and unused_notice_at is null and ${isUnused(now)}
        and (owner_id is not null or exists (
          select from team_member as member
          where member.team_id = board.team_id and member.role = 'owner'
        ))
      limit ${atMost}
      for update
    ), told as (
      insert into notification (id, person_id, kind, board_id, created_at)
      select gen_random_uuid(), person, 'board_unused', due.id, ${now}::timestamptz
      from due cross join lateral (
        select due.owner_id as person where due.owner_id is not null
        union all
        select account_id from team_member as member
        where member.team_id = due.team_id and member.role = 'owner'
      ) as recipient
    )
    update board set unused_notice_at = ${now}::timestamptz
    where id in (select id from due)
  `.execute(database);
  return Number(numAffectedRows);
}

function isUnused(now: Date): RawBuilder<boolean> {
  return sql<boolean>`
    last_used_month + interval '25 months' <= ${now}::timestamptz at time zone 'UTC'
  `;
}
