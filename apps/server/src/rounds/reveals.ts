import { randomInt, randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  isBlank,
  plainText,
  revealBeside,
  revealOperations,
  type BoardState,
  type Id,
  type RevealedNote,
  type RichText,
  type TextField,
} from '@zukumi/model';
import { countdownMs, longestRoundMs } from '@zukumi/model/service';
import { newTextField } from '@zukumi/model/text';
import { sql, type Selectable } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Deadlines, type DueTask } from '../deadlines/deadlines.ts';
import type { ServerDecision } from '../document/board-copy.ts';
import { formerIds } from '../document/document-store.ts';
import { Documents } from '../document/documents.ts';
import { Metrics } from '../metrics/metrics.ts';
import { describeError } from '../log.ts';
import { StopPoints } from '../stop-points.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import { countWorkshopChange } from '../workshop/workshop-store.ts';
import { personFrom } from './owner.ts';
import { areaOf, type StoredRound } from './round-store.ts';
import type { RoundTables } from './tables.ts';
import { needsOf } from '../needs.ts';

/** Last versions can still arrive after everybody has counted down. */
const graceMs = 1_000;
/** Enough for the entry to reach every browser, so that all of them show it at the same moment. */
const showingMs = 1_000;
/** After this time, another instance may try. */
const claimMs = 3_000;
/** The most the source of chance allows. Two equal lots are as good as impossible. */
const largestLot = 2 ** 48 - 1;
/** From then on the notes are placed beside everything else. */
const attemptsInPlace = 3;

type StoredNote = Selectable<RoundTables['hidden_note']>;
interface Claimed {
  readonly id: Id;
  readonly board: Id;
  readonly attempts: number;
}

interface RevealsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly deadlines: Deadlines;
  readonly documents: Documents;
  readonly metrics: Metrics;
  readonly moderation: Moderation;
  readonly stopPoints: StopPoints;
}
export const revealsNeeds = needsOf<RevealsNeeds>('Reveals', {
  database: DATABASE,
  clock: CLOCK,
  deadlines: Deadlines,
  documents: Documents,
  metrics: Metrics,
  moderation: Moderation,
  stopPoints: StopPoints,
});

/** Turns the hidden notes of a round into ordinary ones when its time is up, all of them or none. */
@Injectable()
export class Reveals implements DueTask, OnModuleInit {
  readonly name = 'reveal';
  private readonly logger = new Logger(Reveals.name);

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly deadlines: Deadlines;
  private readonly documents: Documents;
  private readonly metrics: Metrics;
  private readonly moderation: Moderation;
  private readonly stopPoints: StopPoints;

  constructor(
    @revealsNeeds.injected
    { database, clock, deadlines, documents, metrics, moderation, stopPoints }: RevealsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.deadlines = deadlines;
    this.documents = documents;
    this.metrics = metrics;
    this.moderation = moderation;
    this.stopPoints = stopPoints;
  }

  onModuleInit(): void {
    this.deadlines.add(this);
  }

  async claim(now: Date): Promise<(() => Promise<void>) | null> {
    const { rows } = await sql<Claimed>`
      update round set claimed_until = ${after(now, claimMs)}, attempts = attempts + 1
      where id = (
        select id from round
        where shown_at is null
          and (claimed_until is null or claimed_until <= ${now})
          and coalesce(ends_at, starts_at + ${longestRoundMs} * interval '1 millisecond')
            <= ${after(now, -countdownMs - graceMs)}
        order by starts_at
        limit 1
        for update skip locked
      )
      returning id, board_id as board, attempts
    `.execute(this.database);
    const [claimed] = rows;
    return claimed === undefined ? null : () => this.reveal(claimed);
  }

  private async reveal({ id, board, attempts }: Claimed): Promise<void> {
    this.stopPoints.reach('reveal.claimed');
    const isLastResort = attempts > attemptsInPlace;
    if (isLastResort) {
      this.logger.error('revealing in place has failed', { attempts });
      this.metrics.failedReveals.add();
    }
    const version = await this.documents.change(board, (state, transaction) =>
      this.decide(id, state, transaction, isLastResort),
    );
    if (version !== null) this.moderation.announce(board, version);
  }

  private async decide(
    id: Id,
    state: BoardState,
    transaction: Database,
    isLastResort: boolean,
  ): Promise<ServerDecision<number | null>> {
    // Waits for everybody who is saving a note right now and keeps others from starting to.
    const round = await transaction
      .selectFrom('round')
      .selectAll()
      .where('id', '=', id)
      .where('shown_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (round === undefined) return { operations: [], result: null };
    const rows = await transaction
      .selectFrom('hidden_note')
      .selectAll()
      .where('round_id', '=', id)
      .where('content', 'is not', null)
      .orderBy('id')
      .execute();
    const isTaken = await this.takenIds(round.board_id, rows, state, transaction);
    const notes = shuffled(rows).flatMap((row) => this.revealedNote(round, row, isTaken(row.id)));
    const arrange = isLastResort ? revealBeside : revealOperations;
    const { operations, area } = arrange(state, areaOf(round), notes);

    const shownAt = after(this.clock.now(), showingMs);
    await transaction.deleteFrom('hidden_note').where('round_id', '=', id).execute();
    await transaction.deleteFrom('round_done').where('round_id', '=', id).execute();
    await transaction
      .updateTable('round')
      .set({ shown_at: shownAt, rect: area.rect === null ? null : JSON.stringify(area.rect) })
      .where('id', '=', id)
      .execute();
    const version = await countWorkshopChange(transaction, round.board_id);
    this.stopPoints.reach('reveal.before_commit');
    return {
      operations,
      shownAt,
      result: version,
      onSaved: () => {
        this.stopPoints.reach('reveal.after_commit');
      },
      onShownHere: () => {
        this.stopPoints.reach('reveal.before_publish');
      },
    };
  }

  /** Somebody may have created an open object with the id of a note since it was saved. */
  private async takenIds(
    board: Id,
    notes: readonly StoredNote[],
    { objects }: BoardState,
    transaction: Database,
  ): Promise<(id: Id) => boolean> {
    const ids = notes.map(({ id }) => id);
    const former = await formerIds(transaction, board, ids);
    return (id) => {
      const object = objects.get(id);
      return object === undefined ? former.has(id) : object.kind !== 'hidden_sheet';
    };
  }

  private revealedNote(round: StoredRound, note: StoredNote, isTaken: boolean): RevealedNote[] {
    const { content, place, look, owner } = note;
    if (content === null || isBlank(content)) return [];
    // The old id would connect an anonymous note with everything a browser still knows about it.
    const id = round.names === 'anonymous' || isTaken ? randomUUID() : note.id;
    const author = round.names === 'shown' ? personFrom(owner) : null;
    return [{ id, place, look, text: this.revealedText(id, content), author }];
  }

  /**
   * What was accepted once is not measured again. A text that can no longer be built loses its look but
   * not its words, because a single note must not keep all others hidden.
   */
  private revealedText(id: Id, content: RichText): TextField {
    try {
      return newTextField(id, content);
    } catch (error) {
      this.logger.error('note revealed without its look', describeError(error));
      return newTextField(id, withoutLook(content));
    }
  }
}

function withoutLook(content: RichText): RichText {
  const lines = plainText(content).split('\n');
  return {
    type: 'doc',
    content: lines.map((text) => ({
      type: 'paragraph',
      ...(text !== '' && { content: [{ type: 'text', text }] }),
    })),
  };
}

/** Every order is equally likely, because everything gets a place by lot. */
export function shuffled<T>(items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, lot: randomInt(largestLot) }))
    .toSorted((a, b) => a.lot - b.lot)
    .map(({ item }) => item);
}

function after(moment: Date, milliseconds: number): Date {
  return new Date(moment.getTime() + milliseconds);
}
