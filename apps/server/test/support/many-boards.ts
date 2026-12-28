import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../../src/database/database.ts';

interface Amounts {
  /** Teams of the person, and as many again without them. */
  readonly teams: number;
  /** Boards in the teams of the person. */
  readonly own: number;
  /** Boards in teams the person does not belong to. */
  readonly others: number;
}

/** Fills the organization of the person directly, because thousands of requests take too long. */
export function fillOrganization(database: Database, person: Id, amounts: Amounts): Promise<void> {
  // One transaction, because the table of the new teams belongs to its connection.
  return database.transaction().execute((transaction) => fill(transaction, person, amounts));
}

async function fill(
  database: Database,
  person: Id,
  { teams, own, others }: Amounts,
): Promise<void> {
  await sql`
    create temporary table filled_team on commit drop as
      select gen_random_uuid() as id, number, number <= ${teams}::int as is_own
      from generate_series(1, ${teams * 2}::int) as number
  `.execute(database);
  await sql`
    insert into team (id, organization_id, name, color, sign, created_at)
    select filled_team.id, organization_id, 'Team ' || number, 'ocean', 'leaf', now()
    from filled_team, account where account.id = ${person}
  `.execute(database);
  await sql`
    insert into team_member (team_id, account_id, role)
    select id, ${person}, 'member' from filled_team where is_own
  `.execute(database);
  for (const [isOwn, count] of [
    [true, own],
    [false, others],
  ] as const) {
    await sql`
      insert into board (
        id, organization_id, created_by, team_id, member_default, name, language, epoch, creation_key
      )
      select gen_random_uuid(), organization_id, gen_random_uuid(), filled_team.id, 'edit',
        'Plan ' || position, 'en', gen_random_uuid(), gen_random_uuid()
      from generate_series(1, ${count}::int) as position
      join filled_team
        on is_own = ${isOwn} and (number - 1) % ${teams}::int = position % ${teams}::int
      cross join account where account.id = ${person}
    `.execute(database);
  }
  await sql`
    insert into board_text (board_id, source, source_id, text, folded)
    select id, 'name', id, name, lower(name) from board
    on conflict do nothing
  `.execute(database);
  // About a third has been open before, some at the same time.
  await sql`
    insert into board_visit (account_id, board_id, visited_at, view)
    select ${person}, id, date_trunc('milliseconds', now()) - (row_number() over (order by id) / 5) * interval '1 minute',
      '{"center":{"x":0,"y":0},"zoom":1}'
    from board where team_id in (select id from filled_team where is_own)
    order by id limit ${Math.floor(own / 3)}
  `.execute(database);
  await sql`analyze`.execute(database);
}
