import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { PresenterNote } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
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
    if (text !== '' && !(await this.isFrame(board, frame))) throw new ProblemException('not_found');
    await this.database.transaction().execute(async (transaction) => {
      await this.access.requireLasting(board, person, 'edit_objects', transaction);
      if (text === '') {
        await transaction
          .deleteFrom('presenter_note')
          .where('board_id', '=', board)
          .where('frame_id', '=', frame)
          .where('person_id', '=', person)
          .execute();
        return;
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

  private isFrame(board: Id, id: Id): Promise<boolean> {
    return this.documents.read(board, ({ objects }) => objects.get(id)?.kind === 'frame');
  }
}
