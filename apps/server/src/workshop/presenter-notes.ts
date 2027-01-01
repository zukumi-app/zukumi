import { Injectable } from '@nestjs/common';
import type { Id, Seq } from '@zukumi/model';
import type { PresenterNote } from '@zukumi/model/service';
import { sql } from 'kysely';
import { BoardAccess, lockBoard } from '../access/board-access.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

/** Notes for presenting. Everybody only ever gets their own. */
@Injectable()
export class PresenterNotes {
  private readonly database: Database;
  private readonly access: BoardAccess;
  private readonly documents: Documents;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
  ) {
    this.database = database;
    this.access = access;
    this.documents = documents;
  }

  async read(board: Id, person: Id, frame: Id): Promise<PresenterNote> {
    await this.access.require(board, person, 'view');
    const note = await this.database
      .selectFrom('presenter_note')
      .select('text')
      .where('board_id', '=', board)
      .where('frame_id', '=', frame)
      .where('person_id', '=', person)
      .executeTakeFirst();
    return note ?? { text: '' };
  }

  /** Only for people who could present, and only for frames there are, which limits their number. */
  async write(board: Id, person: Id, frame: Id, { text }: PresenterNote): Promise<void> {
    await this.access.requireLasting(board, person, 'edit_objects');
    const found = text === '' ? null : await this.find(board, frame);
    await this.database.transaction().execute(async (transaction) => {
      await lockBoard(transaction, board);
      await this.access.requireLasting(board, person, 'edit_objects', transaction);
      if (found === null) {
        await transaction
          .deleteFrom('presenter_note')
          .where('board_id', '=', board)
          .where('frame_id', '=', frame)
          .where('person_id', '=', person)
          .execute();
        return;
      }
      // A frame erased meanwhile has taken its notes along, and none may come back.
      if (await isDeletedSince(transaction, board, frame, found)) {
        throw new ProblemException('not_found');
      }
      await transaction
        .insertInto('presenter_note')
        .values({ board_id: board, frame_id: frame, person_id: person, text })
        .onConflict((conflict) =>
          conflict.columns(['board_id', 'frame_id', 'person_id']).doUpdateSet({ text }),
        )
        .execute();
    });
  }

  /** The number of a state of the board that has the frame. */
  private async find(board: Id, frame: Id): Promise<Seq> {
    const found = await this.documents.read(board, ({ objects, seq }) =>
      objects.get(frame)?.kind === 'frame' ? seq : null,
    );
    if (found === null) throw new ProblemException('not_found');
    return found;
  }
}

async function isDeletedSince(
  transaction: DatabaseTransaction,
  board: Id,
  object: Id,
  seq: Seq,
): Promise<boolean> {
  const deletion = JSON.stringify([{ op: 'delete', object }]);
  const entry = await transaction
    .selectFrom('board_entry')
    .select('seq')
    .where('board_id', '=', board)
    .where('seq', '>', seq)
    .where(sql<boolean>`operations @> ${deletion}::jsonb`)
    .limit(1)
    .executeTakeFirst();
  return entry !== undefined;
}
