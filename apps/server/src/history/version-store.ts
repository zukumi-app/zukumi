import { randomUUID } from 'node:crypto';
import {
  completeObject,
  limits,
  withoutEditingState,
  withoutLooseEnds,
  type BoardObject,
  type BoardState,
  type Id,
  type Seq,
} from '@zukumi/model';
import type { VersionKind } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';

export interface StoredVersion {
  readonly id: Id;
  readonly kind: VersionKind;
  readonly name: string | null;
  readonly created_at: Date;
  readonly created_by: Id | null;
}

const describing = ['id', 'kind', 'name', 'created_at', 'created_by'] as const;

interface NewVersion {
  readonly kind: VersionKind;
  readonly name: string | null;
  readonly by: Id | null;
  readonly now: Date;
}

export async function insertVersion(
  transaction: Database,
  board: Id,
  { seq, objects }: BoardState,
  { kind, name, by, now }: NewVersion,
): Promise<StoredVersion> {
  return transaction
    .insertInto('board_version')
    .values({
      id: randomUUID(),
      board_id: board,
      seq,
      kind,
      name,
      created_at: now,
      created_by: by,
      objects: JSON.stringify([...objects.values()].map(withoutEditingState)),
    })
    .returning(describing)
    .executeTakeFirstOrThrow();
}

/**
 * Notes that there is a new version, if the last one is old enough. Several instances may try, but
 * only one succeeds. Returns up to which entry deletions are forgotten.
 */
export async function claimAutomaticVersion(
  transaction: Database,
  board: Id,
  now: Date,
): Promise<{ readonly forgottenSeq: Seq } | null> {
  const claimed = await transaction
    .updateTable('board')
    .set({ versioned_at: now })
    .where('id', '=', board)
    .where((builder) =>
      builder.or([
        builder('versioned_at', 'is', null),
        builder('versioned_at', '<=', new Date(now.getTime() - limits.automaticVersionMs)),
      ]),
    )
    .returning('forgotten_seq as forgottenSeq')
    .executeTakeFirst();
  return claimed ?? null;
}

/** How long it still takes until the last version is old enough. Needs the lock of the board. */
export async function restUntilVersion(
  transaction: Database,
  board: Id,
  now: Date,
): Promise<number> {
  const { versioned_at: last } = await transaction
    .selectFrom('board')
    .select('versioned_at')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  return last === null ? 0 : last.getTime() + limits.automaticVersionMs - now.getTime();
}

/**
 * Saves a version the board has been claimed for, without its lock. If something was deleted for good
 * in the meantime, there is no version, because it would bring that back.
 */
export async function insertClaimedVersion(
  database: Database,
  board: Id,
  before: BoardState,
  { now, forgottenSeq }: { readonly now: Date; readonly forgottenSeq: Seq },
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    const details = { kind: 'automatic', name: null, by: null, now } as const;
    const { id } = await insertVersion(transaction, board, before, details);
    const current = await transaction
      .selectFrom('board')
      .select('forgotten_seq as forgottenSeq')
      .where('id', '=', board)
      .forNoKeyUpdate()
      .executeTakeFirstOrThrow();
    if (current.forgottenSeq === forgottenSeq) return;
    await transaction.deleteFrom('board_version').where('id', '=', id).execute();
  });
}

/** From newest to oldest, one more than fits on a page. */
export async function versionsOf(
  database: Database,
  board: Id,
  after: { readonly at: Date; readonly id: Id } | null,
): Promise<StoredVersion[]> {
  return database
    .selectFrom('board_version')
    .select(describing)
    .where('board_id', '=', board)
    .$if(after !== null, (query) =>
      query.where((builder) =>
        builder.or([
          builder('created_at', '<', after?.at ?? new Date(0)),
          builder.and([
            builder('created_at', '=', after?.at ?? new Date(0)),
            builder('id', '>', after?.id ?? ''),
          ]),
        ]),
      ),
    )
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .limit(limits.itemsPerPage + 1)
    .execute();
}

/** Without objects somebody has ordered to delete for good, also before that has happened. */
export async function versionWithObjects(
  database: Database,
  board: Id,
  id: Id,
): Promise<{ readonly version: StoredVersion; readonly objects: BoardObject[] } | null> {
  // Read first, because an order that is executed in between has removed them from the version itself.
  const erased = await objectsBeingErased(database, board);
  const row = await database
    .selectFrom('board_version')
    .select([...describing, 'objects'])
    .where('board_id', '=', board)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { objects, ...version } = row;
  const left = objects.filter((object) => !erased.has(object.id)).map(completeObject);
  return { version, objects: withoutLooseEnds(left) };
}

async function objectsBeingErased(database: Database, board: Id): Promise<ReadonlySet<Id>> {
  const orders = await database
    .selectFrom('deletion_order')
    .select('objects')
    .where('board_id', '=', board)
    .where('kind', '=', 'objects')
    .where('finished_at', 'is', null)
    .execute();
  return new Set(orders.flatMap(({ objects }) => objects ?? []));
}

/**
 * People can ask for versions without a name as often as they like, so the oldest of these have to go.
 * They never drive out those the server has made by itself.
 */
export async function deleteSurplus(transaction: Database, board: Id): Promise<void> {
  await transaction
    .deleteFrom('board_version')
    .where('id', 'in', (query) =>
      query
        .selectFrom('board_version')
        .select('id')
        .where('board_id', '=', board)
        .where('kind', '<>', 'named')
        .where('created_by', 'is not', null)
        .orderBy('created_at', 'desc')
        .orderBy('id')
        .offset(limits.automaticVersions),
    )
    .execute();
}

const safeguardLifetimeMs = 60 * 60_000;

/** One that somebody has asked for a short time ago and that is still the same as the board. */
export async function recentSafeguard(
  transaction: Database,
  board: Id,
  seq: Seq,
  now: Date,
): Promise<StoredVersion | null> {
  const version = await transaction
    .selectFrom('board_version')
    .select(describing)
    .where('board_id', '=', board)
    .where('kind', '=', 'automatic')
    .where('created_by', 'is not', null)
    .where('seq', '=', seq)
    .where('created_at', '>', new Date(now.getTime() - safeguardLifetimeMs))
    .limit(1)
    .executeTakeFirst();
  return version ?? null;
}

export async function countNamedVersions(database: Database, board: Id): Promise<number> {
  const { count } = await database
    .selectFrom('board_version')
    .select((builder) => builder.fn.countAll<number>().as('count'))
    .where('board_id', '=', board)
    .where('kind', '=', 'named')
    .executeTakeFirstOrThrow();
  return count;
}
