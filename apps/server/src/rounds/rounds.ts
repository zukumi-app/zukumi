import { Injectable } from '@nestjs/common';
import { can, isGuest, isVeiled, type Id } from '@zukumi/model';
import { besideContent, type RoundPreview, type RoundSettings } from '@zukumi/model/service';
import { followEntries } from '@zukumi/model/text';
import { BoardAccess } from '../access/board-access.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Database } from '../database/database.ts';
import { entriesAfter } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import {
  changeRoundTime,
  continueRound,
  currentRound,
  incognitoMode,
  insertRound,
  turnOffIncognito,
  type RoundPlace,
  type StoredRound,
} from './round-store.ts';
import { needsOf } from '../needs.ts';

/** Starts the prepared round under the lock of the board. */
export type StartRound = (
  transaction: Database,
  start: { readonly by: Id; readonly at: Date },
) => Promise<void>;

interface RoundsNeeds {
  readonly database: Database;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly moderation: Moderation;
  readonly presentPeople: PresentPeople;
}
export const roundsNeeds = needsOf<RoundsNeeds>('Rounds', {
  database: DATABASE,
  access: BoardAccess,
  documents: Documents,
  moderation: Moderation,
  presentPeople: PresentPeople,
});

/** Steers the rounds of a board. */
@Injectable()
export class Rounds {
  private readonly database: Database;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly moderation: Moderation;
  private readonly presentPeople: PresentPeople;

  constructor(
    @roundsNeeds.injected
    { database, access, documents, moderation, presentPeople }: RoundsNeeds,
  ) {
    this.database = database;
    this.access = access;
    this.documents = documents;
    this.moderation = moderation;
    this.presentPeople = presentPeople;
  }

  /** What the facilitator should know before the start. */
  async preview(
    board: Id,
    { person, role }: Session,
    settings: RoundSettings,
  ): Promise<RoundPreview> {
    const right = await this.access.require(board, person.id, 'edit_objects');
    const candidate = { id: person.id, right, isGuest: isGuest(role) };
    if (!(await this.moderation.isAllowed(board, candidate))) {
      throw new ProblemException('forbidden');
    }
    const present = (await this.presentPeople.on([board])).get(board) ?? [];
    const rights = await this.access.rightsOf(
      board,
      present.map(({ id }) => id),
    );
    const { area } = settings;
    const frames = await this.documents.read(board, ({ objects }) =>
      [...objects.values()].filter(({ id, kind, props }) => {
        if (kind !== 'frame') return false;
        if (area.type === 'board') return true;
        if (area.type === 'frame') return id === area.frame;
        const { x, y, width, height } = area.rect;
        return props.x >= x && props.y >= y && props.x < x + width && props.y < y + height;
      }),
    );
    return {
      present: rights.size,
      cannotWrite: [...rights.values()].filter(
        ({ right: visitorRight, isVisit }) => !can(visitorRight, 'edit_objects') || isVisit,
      ).length,
      frames: frames.length,
    };
  }

  async start(board: Id, session: Session, settings: RoundSettings): Promise<void> {
    await this.moderation.requireModerating(board, session);
    const begin = await this.prepareStart(board, settings);
    await this.moderation.control(board, session, ({ transaction, now }) =>
      begin(transaction, { by: session.person.id, at: now }),
    );
  }

  /**
   * Looks for the place before the board is locked, because reading a board takes long. Under the lock
   * only what has changed since then is left to read.
   */
  async prepareStart(board: Id, settings: RoundSettings): Promise<StartRound> {
    const placeIn = await this.preparePlace(board, settings);
    return async (transaction, start) => {
      await insertRound(transaction, board, {
        settings,
        place: await placeIn(transaction),
        now: start.at,
      });
      await recordEvent(transaction, board, { kind: 'round_started' }, start);
    };
  }

  private async preparePlace(
    board: Id,
    { area }: RoundSettings,
  ): Promise<(transaction: Database) => Promise<RoundPlace>> {
    if (area.type === 'view') return () => Promise.resolve({ rect: area.rect, from: null });
    const known = await this.documents.read(board, (state) => state);
    return async (transaction) => {
      const { objects } = followEntries(known, await entriesAfter(transaction, board, known.seq));
      if (area.type === 'board') return { rect: null, from: besideContent([...objects.values()]) };
      const frame = objects.get(area.frame);
      if (frame?.kind !== 'frame') throw new ProblemException('invalid_request');
      if (isVeiled(frame)) throw new ProblemException('contents_hidden');
      const { x, y, width, height } = frame.props;
      return { rect: { x, y, width, height }, from: null };
    };
  }

  /** Begins the countdown at once. */
  async end(board: Id, session: Session, round: Id): Promise<void> {
    await this.moderation.control(board, session, async ({ transaction, now }) => {
      await this.requireCurrent(transaction, board, round, now);
      await changeRoundTime(transaction, board, 'end', now);
    });
  }

  /** Stops the countdown. The round goes on without an end. */
  async continue(board: Id, session: Session, round: Id): Promise<void> {
    await this.moderation.control(board, session, async ({ transaction, now }) => {
      await continueRound(
        transaction,
        await this.requireCurrent(transaction, board, round, now),
        now,
      );
    });
  }

  /** Everybody who may moderate can end the mode, but only once the notes are shown. */
  async turnOff(board: Id, session: Session, round: Id): Promise<void> {
    await this.moderation.prepare(board, session, async ({ transaction, now }) => {
      const current = (await incognitoMode(transaction, board, now))?.round;
      if (current?.id !== round) throw new ProblemException('round_over');
      if (current.shown_at === null || current.shown_at > now) {
        throw new ProblemException('round_running');
      }
      await turnOffIncognito(transaction, board, now);
    });
  }

  /** Reports that the person has finished writing, or takes that back. */
  async report(board: Id, { person }: Session, round: Id, isDone: boolean): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      // The reveal removes all reports, so it has to wait for this one.
      const current = await transaction
        .selectFrom('round')
        .select('id')
        .where('id', '=', round)
        .where('board_id', '=', board)
        .where('shown_at', 'is', null)
        .forShare()
        .executeTakeFirst();
      // Only now, because the right may have gone while this waited for the round.
      await this.access.requireLasting(board, person.id, 'edit_objects', transaction);
      if (current === undefined) throw new ProblemException('round_over');
      const report = { round_id: round, person_id: person.id };
      if (isDone) {
        await transaction
          .insertInto('round_done')
          .values(report)
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      } else {
        await transaction
          .deleteFrom('round_done')
          .where('round_id', '=', round)
          .where('person_id', '=', person.id)
          .execute();
      }
    });
  }

  private async requireCurrent(
    transaction: Database,
    board: Id,
    round: Id,
    now: Date,
  ): Promise<StoredRound> {
    const current = await currentRound(transaction, board, now);
    if (current?.id !== round) throw new ProblemException('round_over');
    return current;
  }
}
