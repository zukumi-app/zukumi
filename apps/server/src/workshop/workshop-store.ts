import type { Id } from '@zukumi/model';
import type { AgendaStep, ModerationMode } from '@zukumi/model/service';
import type { Selectable, Updateable } from 'kysely';
import type { Database } from '../database/database.ts';
import type { WorkshopTables } from './tables.ts';

export type StoredWorkshop = Omit<Selectable<WorkshopTables['workshop']>, 'board_id'>;

export const withoutTimer = {
  timer_ends_at: null,
  timer_remaining_ms: null,
  timer_duration_ms: null,
} as const;

/** Without a workshop, or after it has ended. */
export const emptyWorkshop = {
  moderator_id: null,
  moderator_seen_at: null,
  open_until: null,
  brief: null,
  tools: null,
  current_step: null,
  turns: null,
  presentation: null,
  ...withoutTimer,
} as const satisfies StoredWorkshop;

export async function settingsOf(
  database: Database,
  board: Id,
): Promise<{ version: number; mode: ModerationMode }> {
  return database
    .selectFrom('board')
    .select(['workshop_version as version', 'moderation as mode'])
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
}

export async function workshopOf(database: Database, board: Id): Promise<StoredWorkshop> {
  const row = await database
    .selectFrom('workshop')
    .selectAll()
    .where('board_id', '=', board)
    .executeTakeFirst();
  return row ?? emptyWorkshop;
}

/** Creates the row with the first change. Needs the lock of the board. */
export async function openWorkshop(transaction: Database, board: Id): Promise<StoredWorkshop> {
  await transaction
    .insertInto('workshop')
    .values({ board_id: board })
    .onConflict((conflict) => conflict.column('board_id').doNothing())
    .execute();
  return workshopOf(transaction, board);
}

export async function changeWorkshop(
  transaction: Database,
  board: Id,
  changes: Updateable<WorkshopTables['workshop']>,
): Promise<void> {
  await transaction.updateTable('workshop').set(changes).where('board_id', '=', board).execute();
}

/** Returns the new version. Everybody has to be told about it once it is saved. */
export async function countWorkshopChange(transaction: Database, board: Id): Promise<number> {
  const { version } = await transaction
    .updateTable('board')
    .set((builder) => ({ workshop_version: builder('workshop_version', '+', 1) }))
    .where('id', '=', board)
    .returning('workshop_version as version')
    .executeTakeFirstOrThrow();
  return version;
}

export async function stepsOf(database: Database, board: Id): Promise<AgendaStep[]> {
  return database
    .selectFrom('agenda_step')
    .select(['id', 'brief', 'frame_id as frame', 'duration_ms as durationMs', 'tools', 'activity'])
    .where('board_id', '=', board)
    .orderBy('position')
    .execute();
}

export async function replaceSteps(
  transaction: Database,
  board: Id,
  steps: readonly AgendaStep[],
): Promise<void> {
  await transaction.deleteFrom('agenda_step').where('board_id', '=', board).execute();
  if (steps.length === 0) return;
  await transaction
    .insertInto('agenda_step')
    .values(
      steps.map(({ id, brief, frame, durationMs, tools, activity }, position) => ({
        board_id: board,
        id,
        position,
        brief,
        frame_id: frame,
        duration_ms: durationMs,
        tools: tools === null ? null : JSON.stringify(tools),
        activity: JSON.stringify(activity),
      })),
    )
    .execute();
}

export async function facilitatorsOf(database: Database, board: Id): Promise<Id[]> {
  const rows = await database
    .selectFrom('board_facilitator')
    .select('person_id as person')
    .where('board_id', '=', board)
    .orderBy('person_id')
    .execute();
  return rows.map(({ person }) => person);
}

export async function replaceFacilitators(
  transaction: Database,
  board: Id,
  people: readonly Id[],
): Promise<void> {
  await transaction.deleteFrom('board_facilitator').where('board_id', '=', board).execute();
  if (people.length === 0) return;
  await transaction
    .insertInto('board_facilitator')
    .values(people.map((person) => ({ board_id: board, person_id: person })))
    .execute();
}
