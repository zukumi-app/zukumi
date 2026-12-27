import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  copyObjects,
  isGuest,
  mayExport,
  picturesIn,
  withoutHidden,
  type BoardCopy,
  type BoardDetails,
  type BoardObject,
  type Id,
} from '@zukumi/model';
import { BoardAccess, lockBoard } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { saveSnapshot } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { versionWithObjects } from '../history/version-store.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { type AddPictures, Media } from '../media/media.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { copyVoteResults } from '../votes/copy-results.ts';
import { hiddenIds, secretPictures } from '../withheld/withheld-store.ts';
import { replaceSteps, stepsOf } from '../workshop/workshop-store.ts';
import { Boards } from '../workspace/boards.ts';
import { createdBoard, insertBoard } from '../workspace/new-board.ts';
import { copiedAgenda } from './copied-agenda.ts';
import { InTurn } from './in-turn.ts';
import { writableObjects } from './writable-objects.ts';

/** New boards with the contents of others. They share nothing with them. */
@Injectable()
export class Copies {
  private readonly turns = new InTurn();

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Boards) private readonly boards: Boards,
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Media) private readonly media: Media,
  ) {}

  /** Whoever may export a board for good may copy it. Guests own no boards. */
  async create(board: Id, session: Session, key: Id, choice: BoardCopy): Promise<BoardDetails> {
    const { person, role } = session;
    if (isGuest(role)) throw new ProblemException('forbidden');
    await this.requireCopyable(board, person.id, choice.version);
    const copy = await this.turns.during(
      person.id,
      async () =>
        (await createdBoard(this.database, person.id, key)) ??
        (await this.copy(board, session, key, choice)) ??
        (await createdBoard(this.database, person.id, key)),
    );
    if (copy === null) throw new ProblemException('not_found');
    return this.boards.details(copy, person.id);
  }

  /** Returns `null` if the same request has been faster. */
  private async copy(
    from: Id,
    session: Session,
    key: Id,
    { name, withVoteResults, version }: BoardCopy,
  ): Promise<Id | null> {
    const { person } = session;
    // The request may have waited for others while the right was withdrawn.
    await this.requireCopyable(from, person.id, version);
    const originals =
      version === undefined
        ? await this.documents.read(from, ({ objects }) => [...objects.values()])
        : await this.objectsOf(from, version);
    await refuseDuringRound(this.database, from, this.clock.now());
    const secret = await secretPictures(this.database, from);
    const empty = originals.filter((object) => picturesIn(object).some((id) => secret.has(id)));
    // The copy gets no file for such a picture, so its object would stay empty for good.
    const shown = withoutHidden(originals, new Set(empty.map(({ id }) => id)));
    const { objects, ids, images } = copyObjects(shown, {
      newId: randomUUID,
      people: 'kept',
    });
    const written = await writableObjects(objects);
    const id = randomUUID();
    const create = (addImages: AddPictures) =>
      this.database.transaction().execute(async (transaction) => {
        const { language, author_display, allows_assigning, start_view } = await transaction
          .selectFrom('board')
          .select(['language', 'author_display', 'allows_assigning', 'start_view'])
          .where('id', '=', from)
          .executeTakeFirstOrThrow();
        const board = await insertBoard(transaction, session, key, { name, language }, id);
        if (board === null) return null;
        const { epoch } = await transaction
          .updateTable('board')
          .set({
            author_display,
            allows_assigning,
            start_view: start_view === null ? null : JSON.stringify(start_view),
            seq: 1,
          })
          .where('id', '=', id)
          .returning('epoch')
          .executeTakeFirstOrThrow();
        const state = {
          epoch,
          seq: 1,
          objects: new Map(written.map((object) => [object.id, object])),
        };
        await saveSnapshot(transaction, id, state, this.clock.now());
        await addImages(transaction);
        await replaceSteps(transaction, id, copiedAgenda(await stepsOf(transaction, from), ids));
        if (withVoteResults) await copyVoteResults(transaction, from, id, ids);
        // Only now, so that people on the board do not wait for a large copy.
        await lockBoard(transaction, from);
        await this.requireCopyable(from, person.id, version, transaction);
        return id;
      });
    return this.media.copyToBoard(from, id, images, create);
  }

  private async requireCopyable(
    board: Id,
    person: Id,
    version: Id | undefined,
    database: Database = this.database,
  ): Promise<void> {
    const action = version === undefined ? 'view' : 'see_history';
    const right = await this.access.requireLasting(board, person, action, database);
    const { exportRight } = await database
      .selectFrom('board')
      .select('export_right as exportRight')
      .where('id', '=', board)
      .executeTakeFirstOrThrow(() => new ProblemException('not_found'));
    if (!mayExport(right, exportRight)) throw new ProblemException('forbidden');
  }

  /** What is hidden right now is missing, as whenever somebody looks at the version. */
  private async objectsOf(board: Id, version: Id): Promise<BoardObject[]> {
    const found = await versionWithObjects(this.database, board, version);
    if (found === null) throw new ProblemException('not_found');
    return withoutHidden(found.objects, await hiddenIds(this.database, board));
  }
}
