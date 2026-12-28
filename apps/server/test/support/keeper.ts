import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardObject, EntryOperation, Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../../src/database/database.ts';
import { loadBoard, saveSnapshot } from '../../src/document/document-store.ts';
import { demoId } from '../../src/identity/demo-persons.ts';
import { BoardFiles } from '../../src/keeper/board-files.ts';
import { hideOutdated } from '../../src/search/board-texts.ts';
import { richText } from './changes.ts';

/** Address of the same database for the process that deletes for good. */
export function asKeeper(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.username = 'zukumi_keeper';
  return url.href;
}

/** An empty place for pictures. */
export async function createFiles(): Promise<{
  readonly directory: string;
  readonly files: BoardFiles;
  readonly remove: () => Promise<void>;
}> {
  const directory = await mkdtemp(join(tmpdir(), 'zukumi-keeper-'));
  return {
    directory,
    files: new BoardFiles(directory),
    remove: () => rm(directory, { recursive: true, force: true }),
  };
}

export const demoBoard = demoId('board/en');

export async function countRows(database: Database, table: string): Promise<number> {
  const { rows } = await sql<{ count: number }>`
    select count(*) as count from ${sql.table(table)}
  `.execute(database);
  return rows[0]?.count ?? Number.NaN;
}

/** Names every table in which a text appears anywhere. */
export async function tablesWith(database: Database, text: string): Promise<string[]> {
  const { rows: tables } = await sql<{ name: string }>`
    select table_name as name from information_schema.tables
    where table_schema = 'public' order by table_name
  `.execute(database);
  const found: string[] = [];
  for (const { name } of tables) {
    const { rows } = await sql`
      select from ${sql.table(name)} as entry where entry::text like ${`%${text}%`} limit 1
    `.execute(database);
    if (rows.length > 0) found.push(name);
  }
  return found;
}

/** Writes entries as the server would, without going through it. */
export async function appendEntries(
  database: Database,
  board: Id,
  ...steps: readonly EntryOperation[][]
): Promise<void> {
  for (const operations of steps) {
    const { seq } = await database
      .updateTable('board')
      .set((value) => ({ seq: value('seq', '+', 1) }))
      .where('id', '=', board)
      .returning('seq')
      .executeTakeFirstOrThrow();
    await database
      .insertInto('board_entry')
      .values({
        board_id: board,
        seq,
        transaction_id: randomUUID(),
        operations: JSON.stringify(operations),
        overruled: '[]',
        created_at: new Date(),
      })
      .execute();
  }
}

/** Creates a note with this text on the board, next to those of the demo. */
export async function addNote(database: Database, board: Id, text: string): Promise<BoardObject> {
  const loaded = await loadBoard(database, board);
  const example = [...(loaded?.state.objects.values() ?? [])].find(({ kind }) => kind === 'note');
  const field = example?.texts['text'];
  if (loaded === null || example === undefined || field === undefined) {
    throw new Error('The demo board has no note');
  }
  const id = randomUUID();
  const note: BoardObject = {
    ...example,
    id,
    createdSeq: loaded.state.seq + 1,
    changedSeqs: {},
    texts: { text: { ...field, generation: id, content: richText(text) } },
  };
  await appendEntries(database, board, [{ op: 'create', object: note }]);
  return note;
}

export async function deleteNote(database: Database, board: Id, note: BoardObject): Promise<void> {
  await appendEntries(database, board, [{ op: 'delete', object: note.id }]);
  await sql`
    insert into deleted_object (board_id, object_id, seq, object, deleted_at)
    select id, ${note.id}::uuid, seq, ${JSON.stringify(note)}::jsonb, now()
    from board where id = ${board}::uuid
  `.execute(database);
  const { seq } = await database
    .selectFrom('board')
    .select('seq')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  await hideOutdated(database, board, [note.id], seq);
}

/** Saves the board as it is now, like an instance does every minute. */
export async function takeSnapshot(database: Database, board: Id): Promise<void> {
  const loaded = await loadBoard(database, board);
  if (loaded === null) throw new Error('There is no such board');
  await saveSnapshot(database, board, loaded.state, new Date());
}

/** Keeps the text of a removed row, as the server does so that it can come back. */
export async function removeText(
  database: Database,
  { board, object, text }: { board: Id; object: Id; text: string },
): Promise<void> {
  await sql`
    insert into removed_text (board_id, object_id, field, text, removed_at)
    values (${board}, ${object}, 'row', to_jsonb(${text}::text), now())
    on conflict (board_id, object_id, field)
      do update set text = excluded.text, removed_at = excluded.removed_at
  `.execute(database);
}
