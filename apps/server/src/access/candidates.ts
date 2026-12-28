import type { Id } from '@zukumi/model';
import { sql, type QueryCreator } from 'kysely';
import type { Database, Tables } from '../database/database.ts';

/**
 * Everybody who may have access, whatever way it comes. Whether they really have, only the rule tells.
 * The administration is left out, because it could open the boards of every team.
 */
export async function candidatesFor(database: Database, board: Id): Promise<Id[]> {
  return (await candidatesOn(database, [board])).map(({ person }) => person);
}

export interface Candidate {
  readonly board: Id;
  readonly person: Id;
}

/** The same for each board of a list. */
export async function candidatesOn(
  database: QueryCreator<Tables>,
  boards: readonly Id[],
): Promise<Candidate[]> {
  const candidates = sql<Candidate>`(
    with place as (
      select id as board, owner_id, team_id, project_id from board where id = any(${boards}::uuid[])
    )
    select board, owner_id as person from place where owner_id is not null
    union select board_id, account_id from board_access where board_id = any(${boards}::uuid[])
    union select place.board, account_id from project_access join place using (project_id)
    union select place.board, account_id from team_member join place using (team_id)
    union select share_link.board_id, account_id from share_link_use
      join share_link on share_link.id = link_id
      where share_link.board_id = any(${boards}::uuid[])
    union select share_link.board_id, guest.id from guest
      join share_link on share_link.id = guest.link_id
      where share_link.board_id = any(${boards}::uuid[])
  )`;
  return database
    .with('candidate', () => candidates)
    .selectFrom('candidate')
    .select(['board', 'person'])
    .execute();
}
