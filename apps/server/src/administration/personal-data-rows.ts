import { type Id, isGuest, plainText } from '@zukumi/model';
import type { Database, Tables } from '../database/database.ts';
import type { SettingsSeal } from '../identity/settings-seal.ts';
import { sql, type Expression, type ExpressionBuilder, type SqlBool } from 'kysely';
import type { RecordedValue } from '../audit/audit-event.ts';
import { deletedAmongHidden, hiddenIds } from '../withheld/withheld-store.ts';
import { objectsNaming } from './named-objects.ts';

/** Boards of a query that the person may look at right now. */
export type VisibleBoards = (board: ExpressionBuilder<Tables, 'board'>) => Expression<SqlBool>;

/**
 * Without the names of projects that are closed to the person. Whoever leads the team may read there
 * whatever the entry says. Guests nowhere learn which projects a team has.
 */
export async function projectsOf(
  database: Database,
  person: Id,
  isVisible: VisibleBoards,
): Promise<object[]> {
  const projects = await database
    .selectFrom('project_access')
    .innerJoin('project', 'project.id', 'project_access.project_id')
    .innerJoin('account', 'account.id', 'project_access.account_id')
    .select((entry) => [
      'project.id as project',
      'project.name',
      'project_access.access_right as right',
      'account.role',
      entry
        .or([
          entry('project_access.access_right', '<>', 'none'),
          entry.exists(
            entry
              .selectFrom('board')
              .select('board.id')
              .whereRef('board.project_id', '=', 'project.id')
              .where(isVisible),
          ),
        ])
        .as('isOpen'),
    ])
    .where('project_access.account_id', '=', person)
    .orderBy('project.id')
    .execute();
  return projects.map(({ name, role, isOpen, ...project }) =>
    isOpen === true && !isGuest(role) ? { ...project, name } : project,
  );
}

/**
 * Notes as they are now, also with what others have changed in them. That is why a board the person
 * may not look at only gives their number.
 */
export async function notesBy(
  database: Database,
  person: Id,
  isVisible: VisibleBoards,
): Promise<object[]> {
  const written = await objectsNaming(database, person, ['author']);
  const byBoard = Map.groupBy(written, ({ board }) => board);
  if (byBoard.size === 0) return [];
  const open = await openAmong(database, [...byBoard.keys()], isVisible);
  return [...byBoard].flatMap(([board, notes]): object[] =>
    open.has(board)
      ? notes.map(({ object: { id, texts }, isDeleted }) => ({
          board,
          id,
          isDeleted,
          text: texts['text'] === undefined ? '' : plainText(texts['text'].content),
        }))
      : [{ board, notes: notes.length }],
  );
}

/**
 * What the person has created or changed last. A board the person may not look at only gives the
 * number, and what is hidden right now would show that it exists.
 */
export async function objectInfoOf(
  database: Database,
  person: Id,
  isVisible: VisibleBoards,
): Promise<object[]> {
  const rows = await database
    .selectFrom('object_info')
    .select((info) => [
      'board_id as board',
      'object_id as object',
      info
        .case()
        .when('created_by', '=', person)
        .then(info.ref('created_at'))
        .end()
        .as('createdAt'),
      info
        .case()
        .when('changed_by', '=', person)
        .then(info.ref('changed_at'))
        .end()
        .as('changedAt'),
    ])
    .where((info) => info.or([info('created_by', '=', person), info('changed_by', '=', person)]))
    .where((info) =>
      info.not(
        info.exists(
          info
            .selectFrom('withheld_object as hidden')
            .select('hidden.object_id')
            .whereRef('hidden.board_id', '=', 'object_info.board_id')
            .whereRef('hidden.object_id', '=', 'object_info.object_id'),
        ),
      ),
    )
    .orderBy('board_id')
    .orderBy('object_id')
    .execute();
  const byBoard = new Map<Id, readonly object[]>();
  for (const [board, objects] of Map.groupBy(rows, (row) => row.board)) {
    const shown = await withoutTiedToHidden(database, board, objects);
    if (shown.length > 0) byBoard.set(board, shown);
  }
  if (byBoard.size === 0) return [];
  const open = await openAmong(database, [...byBoard.keys()], isVisible);
  return [...byBoard].flatMap(([board, objects]): object[] =>
    open.has(board) ? [...objects] : [{ board, objects: objects.length }],
  );
}

/** Without deleted objects that were part of something hidden. Its frame itself stays, empty. */
async function withoutTiedToHidden<Row extends { readonly object: Id }>(
  database: Database,
  board: Id,
  rows: readonly Row[],
): Promise<readonly Row[]> {
  const ids = rows.map(({ object }) => object);
  const tied = await deletedAmongHidden(database, board, ids);
  if (tied.size === 0) return rows;
  const hidden = await hiddenIds(database, board);
  return rows.filter(({ object }) => !tied.has(object) || hidden.has(object));
}

async function openAmong(
  database: Database,
  boards: readonly Id[],
  isVisible: VisibleBoards,
): Promise<ReadonlySet<Id>> {
  const visible = await database
    .selectFrom('board')
    .select('id')
    .where('id', 'in', boards)
    .where(isVisible)
    .execute();
  return new Set(visible.map(({ id }) => id));
}

export async function eventsOf(database: Database, person: Id): Promise<object[]> {
  const isAffected = sql<boolean>`(
    target_id is not distinct from ${person}::uuid
    or coalesce(before ->> 'person', after ->> 'person') is not distinct from ${person}
    or before ->> 'id' is not distinct from ${person}
    or after ->> 'id' is not distinct from ${person}
  )`;
  const events = await database
    .selectFrom('audit_event')
    .select([
      'happened_at as at',
      'action',
      sql<boolean>`actor_id is not distinct from ${person}::uuid`.as('isOwnAction'),
      isAffected.as('isAffected'),
      'before',
      'after',
    ])
    .where((event) => event.or([event('actor_id', '=', person), isAffected]))
    .orderBy('happened_at')
    .execute();
  return events.map(({ before, after, ...event }) => ({
    ...event,
    before: withoutIds(before),
    after: withoutIds(after),
  }));
}

/** What somebody has got or lost, but not who it was. */
function withoutIds(value: RecordedValue | null) {
  if (typeof value !== 'object' || value === null) return value;
  if ('rights' in value) return value.rights.map(({ type, right }) => ({ type, right }));
  if ('person' in value) return value.value;
  return 'type' in value ? value.type : value;
}

export async function commentsBy(database: Database, person: Id): Promise<object[]> {
  const comments = await database
    .selectFrom('comment')
    .innerJoin('comment_thread', 'comment_thread.id', 'comment.thread_id')
    .select([
      'comment_thread.board_id as board',
      'comment.thread_id as thread',
      'comment.body',
      'comment.created_at as createdAt',
      'comment.edited_at as editedAt',
      'comment.deleted_at as deletedAt',
    ])
    .where('comment.author_id', '=', person)
    .orderBy('comment.created_at')
    .execute();
  // Shows where the person has mentioned somebody, but not whom.
  return comments.map(({ body, ...comment }) => ({
    ...comment,
    body: body.map((part) => (part.type === 'mention' ? { type: part.type } : part)),
  }));
}

export interface PersonalDataSection {
  readonly name: string;
  /** Columns with the id of the person this section covers. */
  readonly columns: readonly string[];
  /** Only the person may see it, not even the administration. */
  readonly isPrivate: boolean;
  read: (
    database: Database,
    person: Id,
    isVisible: VisibleBoards,
    seal: SettingsSeal,
  ) => Promise<unknown>;
}
