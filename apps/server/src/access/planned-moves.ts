import type { Id, Right } from '@zukumi/model';
import { sql, type QueryCreator } from 'kysely';
import type { Tables } from '../database/database.ts';

/** What moving a board writes, in the words of the database. */
export interface PlannedMove {
  readonly id: Id;
  readonly owner_id: Id | null;
  readonly team_id: Id | null;
  readonly project_id: Id | null;
  readonly member_default: Right | null;
  /** Whoever moves the board, and the entry they have there afterwards. */
  readonly person: Id;
  readonly entry: Right | null;
  /** Whose full access becomes the right to edit. */
  readonly limited: readonly Id[];
}

/**
 * Lets queries see the boards as if they had moved. Nothing is written or locked: the planned rows take
 * the names of the tables, so that the rule for rights stays the same. Has only the moved boards, and
 * only the columns that decide about rights.
 */
export function withMoves(
  database: QueryCreator<Tables>,
  moves: readonly PlannedMove[],
): QueryCreator<Tables> {
  return database
    .with(
      'planned',
      () => sql<object>`(
        select * from jsonb_to_recordset(${JSON.stringify(moves)}::jsonb) as move(
          id uuid, owner_id uuid, team_id uuid, project_id uuid, member_default text,
          person uuid, entry text, limited uuid[]
        )
      )`,
    )
    .with(
      'board',
      () => sql<object>`(
        select board.id, board.organization_id, board.trashed_at,
          planned.owner_id, planned.team_id, planned.project_id, planned.member_default
        from planned join board on board.id = planned.id
      )`,
    )
    .with(
      'board_access',
      () => sql<object>`(
        select entry.board_id, entry.account_id,
            case when entry.account_id = any(planned.limited) then 'edit'
              else entry.access_right end as access_right
          from planned join board_access as entry on entry.board_id = planned.id
          where entry.account_id <> planned.person
        union all
        select id, person, entry from planned where entry is not null
      )`,
    );
}
