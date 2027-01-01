import { randomUUID } from 'node:crypto';
import { acceptedResult, applyServerChange, idSchema, type Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import type { Database } from '../database/database.ts';
import { loadBoard, saveChanges, saveSnapshot } from '../document/document-store.ts';
import { emptyErasedNotes, heldRounds, holdOpenRounds } from './erased-notes.ts';
import { keepFormerOwners, withoutDeletedProjects } from './moved-boards.ts';
import { listFromVersions } from './objects-in-versions.ts';
import type { RecoveryRecord } from './recovery-list.ts';
import { recoverySources, type RecoverySource } from './recovery-sources.ts';
import { hiddenNotes, repeatWithdrawal, withoutOutdated } from './withdrawn-notes.ts';

/** Farther than any board can have come since the backup. */
const seqLeap = 1_000_000;

const objectsOrderSchema = z.object({ board_id: idSchema, objects: z.array(idSchema) });

export interface NotReplayed {
  readonly source: string;
  readonly key: RecoveryRecord['key'];
  /** Code of the database, the name of the error, or why something waits for a decision. */
  readonly reason: string;
}

export interface Replayed {
  readonly applied: number;
  /** Rights at something, or for somebody, that has come after the backup. */
  readonly skipped: number;
  /** Somebody has to look at these before anybody gets access. */
  readonly failures: readonly NotReplayed[];
}

/**
 * Deletes and withdraws again what was deleted or withdrawn after the backup. Needs the rights of the
 * owner of the tables, and nobody else may use the database meanwhile.
 */
export async function replayRecords(
  database: Database,
  records: readonly RecoveryRecord[],
): Promise<Replayed> {
  let applied = 0;
  let skipped = 0;
  const failures: NotReplayed[] = [];
  for (const record of withoutDeletedProjects(withoutOutdated(records))) {
    try {
      if (await isOutOfReach(database, record)) {
        skipped += 1;
        continue;
      }
      await replay(database, record);
      applied += 1;
    } catch (error) {
      failures.push({ source: record.source, key: record.key, reason: codeOf(error) });
    }
  }
  failures.push(...(await keepAccounts(database, records)));
  failures.push(...(await holdRounds(database)));
  // Everything the replay itself has noted is in the list already.
  await sql`delete from recovery_record`.execute(database);
  return { applied, skipped, failures };
}

/** Only after everything else it is certain who owns which board. */
async function keepAccounts(
  database: Database,
  records: readonly RecoveryRecord[],
): Promise<NotReplayed[]> {
  const kept = await keepFormerOwners(database, records);
  return kept.map(({ account, board }) => ({
    source: 'account',
    key: { id: account, board_id: board },
    reason: 'owns_moved_board',
  }));
}

/** Last, because only then it is certain which notes are left. */
async function holdRounds(database: Database): Promise<NotReplayed[]> {
  await holdOpenRounds(database);
  const held = await heldRounds(database);
  return held.map(({ id, board }) => ({
    source: 'round',
    key: { id, board_id: board },
    reason: 'held_back',
  }));
}

/** Whether a right is noted whose board, project or person the backup does not have. */
async function isOutOfReach(
  database: Database,
  { source, key, change }: RecoveryRecord,
): Promise<boolean> {
  const leadsTo = recoverySources[source]?.leadsTo;
  if (change === null || leadsTo === undefined) return false;
  const conditions = Object.entries(leadsTo).map(([name, tables]) => {
    const places = tables.map(
      (table) => sql`exists (
        select from ${sql.table(table)} as place where place.id = ${valueOf(source, name, key)}
      )`,
    );
    return sql`(${sql.join(places, sql` or `)})`;
  });
  const { rows } = await sql<{ isThere: boolean }>`
    select ${sql.join(conditions, sql` and `)} as "isThere"
  `.execute(database);
  return rows[0]?.isThere !== true;
}

async function replay(database: Database, record: RecoveryRecord): Promise<void> {
  const { source, key, change, at } = record;
  if (source === 'deletion_order') {
    const { board_id: board, objects } = objectsOrderSchema.parse(key);
    await eraseObjectsAgain(database, board, objects, new Date(at));
    return;
  }
  if (source === hiddenNotes) {
    await repeatWithdrawal(database, record);
    return;
  }
  const known = recoverySources[source];
  if (known === undefined) throw new Error('Nobody knows this table');
  const row = sql.table(source);
  // Names come from the list of this program, only the values from the file.
  const isRow = sql.join(
    known.key.map((name) => sql`${sql.ref(name)} = ${valueOf(source, name, key)}`),
    sql` and `,
  );
  if (change === null) {
    if (source === 'account') await endAccount(database, isRow, at);
    else await sql`delete from ${row} where ${isRow}`.execute(database);
    if (source === 'board') await orderFiles(database, idSchema.parse(key['id']), new Date(at));
    return;
  }
  if (source === 'vote' || source === 'round') {
    await endNow(database, source, isRow);
    return;
  }
  await changeRow(database, record, known, isRow);
}

async function changeRow(
  database: Database,
  record: RecoveryRecord,
  known: RecoverySource,
  isRow: RawBuilder<unknown>,
): Promise<void> {
  const { source, change } = record;
  if (change === null) return;
  // A list written by an older version may lack a column.
  const columns = known.columns.filter((name) => name in change);
  if (known.leadsTo !== undefined) {
    await give(database, record, known.key, columns);
    return;
  }
  if (columns.length === 0) return;
  const values = columns.map((name) => sql`${sql.ref(name)} = ${valueOf(source, name, change)}`);
  await sql`update ${sql.table(source)} set ${sql.join(values)} where ${isRow}`.execute(database);
}

/** The entry may be new or there already. */
async function give(
  database: Database,
  { source, key, change }: RecoveryRecord,
  keys: readonly string[],
  columns: readonly string[],
): Promise<void> {
  const row = { ...key, ...change };
  const names = [...keys, ...columns];
  const listed = (list: readonly string[]) => sql.join(list.map((name) => sql.ref(name)));
  const changes = columns.map((name) => sql`${sql.ref(name)} = ${sql.ref(`excluded.${name}`)}`);
  await sql`
    insert into ${sql.table(source)} (${listed(names)})
    values (${sql.join(names.map((name) => valueOf(source, name, row)))})
    on conflict (${listed(keys)})
    do ${changes.length === 0 ? sql`nothing` : sql`update set ${sql.join(changes)}`}
  `.execute(database);
}

/** Lets the database turn the value into the type of its column. */
function valueOf(
  table: string,
  name: string,
  values: Readonly<Record<string, unknown>>,
): RawBuilder<unknown> {
  const value = JSON.stringify({ [name]: values[name] ?? null });
  return sql`(
    select ${sql.ref(`value.${name}`)}
    from jsonb_populate_record(null::${sql.table(table)}, ${value}::jsonb) as value
  )`;
}

/** Locked at once. The keeper deletes the account and everything with it as soon as it starts. */
async function endAccount(database: Database, isRow: RawBuilder<unknown>, at: string) {
  await sql`
    update account
    set blocked_at = coalesce(blocked_at, ${at}::timestamptz), deletion_at = ${at}::timestamptz
    where ${isRow}
  `.execute(database);
}

/** The server closes it and shows the result as soon as it starts. */
async function endNow(database: Database, source: 'vote' | 'round', isRow: RawBuilder<unknown>) {
  const end = source === 'vote' ? sql.ref('closed_at') : sql.ref('shown_at');
  await sql`
    update ${sql.table(source)} set ends_at = now(), remaining_ms = null
    where ${isRow} and ${end} is null
  `.execute(database);
}

async function orderFiles(database: Database, board: Id, at: Date): Promise<void> {
  await database
    .insertInto('deletion_order')
    .values({ id: randomUUID(), kind: 'board', target: board, board_id: board, ordered_at: at })
    .execute();
}

/** They may still be on the board, because somebody has deleted them after the backup. */
async function eraseObjectsAgain(
  database: Database,
  board: Id,
  objects: readonly Id[],
  at: Date,
): Promise<void> {
  await emptyErasedNotes(database, board, objects);
  const loaded = await loadBoard(database, board);
  if (loaded === null) return;
  const present = objects.filter((id) => loaded.state.objects.has(id));
  await database.transaction().execute(async (transaction) => {
    if (present.length > 0) {
      const operations = present.map((object) => ({ op: 'delete', object }) as const);
      const { state, entry, deleted } = applyServerChange(loaded.state, operations, {
        transaction: randomUUID(),
      });
      const changes = {
        seq: entry.seq,
        saved: [{ entry, result: acceptedResult(entry, []) }],
        restored: [],
        deleted: deleted.map((object) => ({ object, seq: entry.seq })),
        removedTexts: new Map(),
      };
      await saveChanges(transaction, board, changes, at);
      await saveSnapshot(transaction, board, state, at);
    }
    await listFromVersions(transaction, board, objects, at);
    const known = await transaction
      .selectFrom('deleted_object')
      .select('object_id')
      .where('board_id', '=', board)
      .where('object_id', '=', sql<Id>`any(${objects}::uuid[])`)
      .execute();
    // The others were created after the backup and have never been here.
    if (known.length === 0) return;
    await transaction
      .insertInto('deletion_order')
      .values({
        id: randomUUID(),
        kind: 'objects',
        target: board,
        board_id: board,
        ordered_at: at,
        objects: sql<Id[]>`${known.map(({ object_id: id }) => id)}::uuid[]`,
      })
      .execute();
  });
}

/**
 * Gives every board a new history, so that browsers notice that theirs has ended. They load the board
 * again and offer what they have not sent yet. Returns the boards that cannot be read.
 */
export async function renewHistories(database: Database): Promise<Id[]> {
  const unreadable: Id[] = [];
  const boards = await database.selectFrom('board').select('id').orderBy('id').execute();
  for (const { id } of boards) {
    try {
      const loaded = await loadBoard(database, id);
      if (loaded === null) continue;
      const seq = loaded.state.seq + seqLeap;
      await database.transaction().execute(async (transaction) => {
        await transaction
          .updateTable('board')
          .set({ epoch: randomUUID(), seq, forgotten_seq: seq })
          .where('id', '=', id)
          .execute();
        await saveSnapshot(transaction, id, { ...loaded.state, seq }, new Date());
      });
    } catch {
      unreadable.push(id);
    }
  }
  return unreadable;
}

/** Nobody knows which of them somebody has ended since the backup. */
export async function endOpenings(database: Database): Promise<void> {
  await database
    .updateTable('workshop')
    .set({ open_until: null })
    .where('open_until', 'is not', null)
    .execute();
}

/** Everybody signs in again, because nobody knows which sessions have ended since the backup. */
export async function endSessions(database: Database): Promise<number> {
  const { numDeletedRows } = await database.deleteFrom('session').executeTakeFirstOrThrow();
  return Number(numDeletedRows);
}

/**
 * Nobody gets mail before signing in again, because nobody knows which addresses have come to belong to
 * somebody else since the backup.
 */
export async function forgetConfirmations(database: Database): Promise<void> {
  await database
    .updateTable('account')
    .set({ email_confirmed_at: null })
    .where('email_confirmed_at', 'is not', null)
    .execute();
}

function codeOf(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  return 'code' in error && typeof error.code === 'string' ? error.code : error.name;
}
