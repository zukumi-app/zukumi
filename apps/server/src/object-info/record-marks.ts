import type { BoardObject, Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { isAnonymous, type Mark } from './marks.ts';

const minute = 60_000;

/** Nothing more exact than what people see. */
export function stampOf(now: Date): Date {
  return new Date(Math.floor(now.getTime() / minute) * minute);
}

/**
 * Keeps who has created an object and who has changed it last, all of them at once, because the board
 * is locked meanwhile. Rows that say the same already are left alone.
 */
export async function recordMarks(
  transaction: Database,
  board: Id,
  marks: ReadonlyMap<Id, Mark>,
  now: Date,
): Promise<void> {
  const all = [...marks];
  const forgotten = all.filter(([, mark]) => mark.isForgotten).map(([id]) => id);
  if (forgotten.length > 0) {
    await sql`
      update object_info set changed_at = null, changed_by = null
      where board_id = ${board}::uuid and object_id = any(${forgotten}::uuid[])
        and changed_at is not null
    `.execute(transaction);
  }

  const kept = all.filter(
    ([, { created, changed, isSealed }]) => isSealed || (created ?? changed) !== null,
  );
  if (kept.length === 0) return;
  const stamp = stampOf(now);
  await sql`
    insert into object_info as known (
      board_id, object_id, created_at, created_by, changed_at, changed_by, is_sealed
    )
    select ${board}::uuid, mark.object,
      case when mark.created is not null then ${stamp}::timestamptz end, creator.id,
      case when mark.changed is not null then ${stamp}::timestamptz end, changer.id,
      mark.sealed
    from unnest(
      ${kept.map(([id]) => id)}::uuid[],
      ${kept.map(([, { created }]) => created)}::uuid[],
      ${kept.map(([, { changed }]) => changed)}::uuid[],
      ${kept.map(([, { isSealed }]) => isSealed)}::boolean[]
    ) as mark (object, created, changed, sealed)
    left join account as creator on creator.id = mark.created and creator.role <> 'guest'
    left join account as changer on changer.id = mark.changed and changer.role <> 'guest'
    on conflict (board_id, object_id) do update set
      changed_at = excluded.changed_at, changed_by = excluded.changed_by
    where not known.is_sealed and (known.changed_at, known.changed_by)
      is distinct from (excluded.changed_at, excluded.changed_by)
  `.execute(transaction);
}

/** On every board, because the setting may be turned on after somebody has begun with a template. */
export async function markFromTemplate(
  transaction: Database,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  await sql`
    insert into object_info (board_id, object_id, is_from_template)
    select ${board}::uuid, id, true from unnest(${objects}::uuid[]) as id
  `.execute(transaction);
}

export async function thoseFromTemplates(
  transaction: Database,
  board: Id,
  objects: readonly Id[],
): Promise<ReadonlySet<Id>> {
  if (objects.length === 0) return new Set();
  const { rows } = await sql<{ id: Id }>`
    select object_id as id from object_info
    where board_id = ${board}::uuid and object_id = any(${objects}::uuid[]) and is_from_template
  `.execute(transaction);
  return new Set(rows.map(({ id }) => id));
}

/** Whether a note among them keeps back who has written it, so that no copy may tell either. */
export async function hasAnonymous(
  transaction: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<boolean> {
  const anonymous = objects.filter(isAnonymous).map(({ id }) => id);
  const fromTemplate = await thoseFromTemplates(transaction, board, anonymous);
  return anonymous.length > fromTemplate.size;
}

/**
 * What names nobody has to stay. Otherwise turning it on again could name somebody from Incognito, or
 * nobody for what comes from a template.
 */
export async function forgetMarks(transaction: Database, board: Id): Promise<void> {
  await transaction
    .deleteFrom('object_info')
    .where('board_id', '=', board)
    .where('is_sealed', '=', false)
    .where('is_from_template', '=', false)
    .execute();
  await transaction
    .updateTable('object_info')
    .set({ changed_at: null, changed_by: null })
    .where('board_id', '=', board)
    .where('changed_at', 'is not', null)
    .execute();
}
