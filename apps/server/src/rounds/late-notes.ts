import { Injectable } from '@nestjs/common';
import { lateNoteOperations, type Id } from '@zukumi/model';
import { incognitoAfterRevealMs, type LateNote } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import type { ServerDecision } from '../document/board-copy.ts';
import { formerIds, objectLimitOf } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { sentText } from './fresh-text.ts';
import { areaOf, refuseDuringRound, type StoredRound } from './round-store.ts';
import { Inject } from '../inject.ts';

/** Notes that arrive after their round was shown. They keep the rule about names it had. */
@Injectable()
export class LateNotes {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
  }

  /** Asking again with the same id changes nothing. */
  async add(board: Id, { person }: Session, round: Id, note: LateNote): Promise<void> {
    await this.access.requireLasting(board, person.id, 'edit_objects');
    const over = await shownRound(this.database, board, round);
    if (isTooLate(over, this.clock.now())) throw new ProblemException('round_over');
    const text = sentText(note.id, note.content);
    if (!text.ok) throw new ProblemException('invalid_request');
    await this.documents.change(
      board,
      async (state, transaction): Promise<ServerDecision<null>> => {
        const { objects } = state;
        await this.access.requireLasting(board, person.id, 'edit_objects', transaction);
        await refuseDuringRound(transaction, board, this.clock.now());
        const former = await formerIds(transaction, board, [note.id]);
        if (objects.has(note.id) || former.has(note.id)) return { operations: [], result: null };
        if (objects.size >= (await objectLimitOf(transaction, board))) {
          throw new ProblemException('quota_exceeded');
        }
        const author = over.names === 'shown' ? person.id : null;
        const look = over.look ?? note.look;
        const revealed = { id: note.id, place: note.place, look, text: text.field, author };
        return { operations: lateNoteOperations(state, areaOf(over), revealed), result: null };
      },
    );
  }
}

/** Otherwise an old round would be a way to write without a name forever. */
function isTooLate({ shown_at: shownAt }: StoredRound, now: Date): boolean {
  return shownAt === null || now.getTime() >= shownAt.getTime() + incognitoAfterRevealMs;
}

async function shownRound(database: Database, board: Id, id: Id): Promise<StoredRound> {
  const round = await database
    .selectFrom('round')
    .selectAll()
    .where('id', '=', id)
    .where('board_id', '=', board)
    .where('shown_at', 'is not', null)
    .executeTakeFirst();
  if (round === undefined) throw new ProblemException('not_found');
  return round;
}
