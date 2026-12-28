import {
  foldText,
  lastChangeOf,
  writtenIn,
  type BoardObject,
  type BoardState,
  type Id,
  type Seq,
} from '@zukumi/model';
import type { CommentBody } from '@zukumi/model/service';
import { sql, type SelectQueryBuilder } from 'kysely';
import type { Database, Tables } from '../database/database.ts';

/** Belongs into the transaction that changes the name. */
export async function setName(transaction: Database, board: Id, name: string): Promise<void> {
  await setText(transaction, { board_id: board, source: 'name', source_id: board }, name);
}

export interface WrittenComment {
  readonly id: Id;
  /** The object it is about, or `null` for a place on the board. */
  readonly object: Id | null;
  readonly body: CommentBody;
}

/** Belongs into the transaction that writes the comment. */
export async function setComment(
  transaction: Database,
  board: Id,
  { id, object, body }: WrittenComment,
): Promise<void> {
  const place = { board_id: board, source: 'comment', source_id: id, object_id: object } as const;
  await setText(transaction, place, writtenInComment(body));
}

/** Without the people mentioned, because names do not belong into the index. */
function writtenInComment(body: CommentBody): string {
  return body.map((part) => (part.type === 'text' ? part.text : ' ')).join('');
}

async function setText(
  transaction: Database,
  place: {
    readonly board_id: Id;
    readonly source: 'name' | 'comment';
    readonly source_id: Id;
    readonly object_id?: Id | null;
  },
  text: string,
): Promise<void> {
  const values = { text, folded: foldText(text).folded };
  await transaction
    .insertInto('board_text')
    .values({ ...place, ...values })
    .onConflict((conflict) =>
      conflict.columns(['board_id', 'source', 'source_id']).doUpdateSet(values),
    )
    .execute();
}

/** Nobody finds anything on the board any more until its contents are indexed again. */
export async function forgetObjects(database: Database, board: Id): Promise<void> {
  await database
    .deleteFrom('board_text')
    .where('board_id', '=', board)
    .where('source', '=', 'object')
    .execute();
}

/**
 * From now on nobody finds these objects and the comments about them. The next snapshot adds those
 * that are in the document again. Belongs into the transaction that saves the change with the number.
 */
export async function hideOutdated(
  transaction: Database,
  board: Id,
  objects: readonly Id[],
  seq: Seq,
): Promise<void> {
  if (objects.length === 0) return;
  await sql`
    insert into board_text_outdated (board_id, object_id, seq)
    select distinct ${board}::uuid, object, ${seq}::bigint
    from unnest(${objects}::uuid[]) as object
  `.execute(transaction);
}

/**
 * Makes the texts of the board those of the state. Belongs into the transaction that saves the
 * snapshot, whose lock keeps others from doing the same. An older state changes nothing.
 */
export async function indexObjects(
  transaction: Database,
  board: Id,
  { seq, objects }: BoardState,
): Promise<void> {
  const { indexed } = await transaction
    .selectFrom('board_snapshot')
    .select('indexed_seq as indexed')
    .where('board_id', '=', board)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const since = indexed ?? -1;
  if (since >= seq) return;

  const upToNow = transaction
    .deleteFrom('board_text_outdated')
    .where('board_id', '=', board)
    .where('seq', '<=', seq);
  const outdated = await upToNow.returning('object_id').execute();
  const hidden = new Set(outdated.map(({ object_id: object }) => object));
  const rows = await transaction
    .selectFrom('board_text')
    .select('source_id as object')
    .where('board_id', '=', board)
    .where('source', '=', 'object')
    .execute();
  const known = new Set(rows.map(({ object }) => object));
  // Bringing an object back is no change of it, and an older server does not even note it.
  const changed = [...objects.values()].filter(
    (object) => lastChangeOf(object) > since || hidden.has(object.id) || !known.has(object.id),
  );
  await writeTexts(transaction, board, changed);
  await sql`
    delete from board_text
    where board_id = ${board}::uuid and source = 'object'
      and source_id = any(${[...known].filter((object) => !objects.has(object))}::uuid[])
  `.execute(transaction);
  await transaction
    .updateTable('board_snapshot')
    .set({ indexed_seq: seq })
    .where('board_id', '=', board)
    .execute();
}

/**
 * Objects without a text get a row as well. It says that comments about them may be found. One
 * parameter for all rows, because their number is not limited.
 */
async function writeTexts(
  transaction: Database,
  board: Id,
  objects: readonly BoardObject[],
): Promise<void> {
  if (objects.length === 0) return;
  const rows = objects.map((object) => {
    const text = writtenIn(object).join('\n');
    return { id: object.id, text, folded: foldText(text).folded };
  });
  await sql`
    insert into board_text (board_id, source, source_id, object_id, text, folded)
    select ${board}::uuid, 'object', id, id, text, folded
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as written
      (id uuid, text text, folded text)
    on conflict (board_id, source, source_id)
      do update set text = excluded.text, folded = excluded.folded
  `.execute(transaction);
}

/**
 * All texts that may be found. Objects have to be in the document, whatever the reason is that they
 * have left it. A comment about an object needs the object.
 */
export function findableTexts(
  database: Database,
): SelectQueryBuilder<Tables, 'board_text', object> {
  return database.selectFrom('board_text').where((text) =>
    text.and([
      text.or([
        text('board_text.object_id', 'is', null),
        text.and([
          text.exists(
            text
              .selectFrom('board_text as about')
              .select('about.source_id')
              .whereRef('about.board_id', '=', 'board_text.board_id')
              .whereRef('about.source_id', '=', 'board_text.object_id')
              .where('about.source', '=', 'object'),
          ),
          text.not(
            text.exists(
              text
                .selectFrom('board_text_outdated as outdated')
                .select('outdated.object_id')
                .whereRef('outdated.board_id', '=', 'board_text.board_id')
                .whereRef('outdated.object_id', '=', 'board_text.object_id'),
            ),
          ),
        ]),
      ]),
      // A deleted comment stays for a while, so that it can come back.
      text.not(
        text.exists(
          text
            .selectFrom('comment')
            .select('comment.id')
            .whereRef('comment.id', '=', 'board_text.comment_id')
            .where('comment.deleted_at', 'is not', null),
        ),
      ),
    ]),
  );
}

export interface WantedText {
  /** Without case and accents. */
  readonly folded: string;
  readonly isNameOnly: boolean;
}

/** Boards with at least one text that matches. Says nothing about who may see them. */
export function boardsWith(
  database: Database,
  { folded, isNameOnly }: WantedText,
): SelectQueryBuilder<Tables, 'board_text', { board_id: Id }> {
  return findableTexts(database)
    .select('board_text.board_id')
    .where('board_text.folded', 'like', likePattern(folded))
    .$if(isNameOnly, (texts) => texts.where('board_text.source', '=', 'name'));
}

/** Matches the text anywhere. Signs with a meaning of their own only stand for themselves. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}
