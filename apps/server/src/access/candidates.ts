import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';

/**
 * Everybody who may have access, whatever way it comes. Whether they really have, only the rule tells.
 * The administration is left out, because it could open the boards of every team.
 */
export async function candidatesFor(database: Database, board: Id): Promise<Id[]> {
  const { rows } = await sql<{ person: Id }>`
    with place as (select owner_id, team_id, project_id from board where id = ${board}::uuid)
    select owner_id as person from place where owner_id is not null
    union select account_id from board_access where board_id = ${board}::uuid
    union select account_id from project_access join place using (project_id)
    union select account_id from team_member join place using (team_id)
    union select account_id from share_link_use join share_link on share_link.id = link_id
      where share_link.board_id = ${board}::uuid
    union select guest.id from guest join share_link on share_link.id = guest.link_id
      where share_link.board_id = ${board}::uuid
  `.execute(database);
  return rows.map(({ person }) => person);
}
