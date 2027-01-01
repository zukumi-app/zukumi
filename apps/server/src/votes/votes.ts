import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { idSchema, limits, type Id } from '@zukumi/model';
import {
  changeTime,
  endingIn,
  restOf,
  type Page,
  type TimeBox,
  type TimeChange,
  type VoteInfo,
  type VoteResult,
  type VoteStart,
} from '@zukumi/model/service';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { recordEvent } from '../events/record-event.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { refuseDuringRound } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import { changeWorkshop, countWorkshopChange, withoutTimer } from '../workshop/workshop-store.ts';
import { hiddenIds, isFrameHidden, isHidden } from '../withheld/withheld-store.ts';
import type { VoteTables } from './tables.ts';
import { needsOf } from '../needs.ts';

export type StoredVote = Selectable<VoteTables['vote']>;

/** Choices name people, so a vote without an end does not stay open any longer. */
const longestWithoutEndMs = 24 * 60 * 60 * 1000;

/** Nobody knows when it was paused. By then every other vote is over, however late it was paused. */
const longestPausedMs = limits.longestVoteMs + longestWithoutEndMs;

/** Each of them needs a connection to the database for a moment. */
const overdueAtOnce = 5;

const positionSchema = z.object({
  startedAt: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

interface VotesNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly moderation: Moderation;
}
export const votesNeeds = needsOf<VotesNeeds>('Votes', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  moderation: Moderation,
});

/** Votes of a board, from the start to the ranking. Who has voted for what never leaves this module. */
@Injectable()
export class Votes {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly moderation: Moderation;

  constructor(@votesNeeds.injected { database, clock, access, documents, moderation }: VotesNeeds) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.moderation = moderation;
  }

  /** Newest first. */
  list(board: Id, person: Id, cursor: string | undefined): Promise<Page<VoteInfo>> {
    return this.access.answer(board, person, 'view', () =>
      this.pageAfter(board, decodeCursor(positionSchema, cursor)),
    );
  }

  private async pageAfter(
    board: Id,
    after: z.infer<typeof positionSchema> | null,
  ): Promise<Page<VoteInfo>> {
    const rows = await this.database
      .selectFrom('vote')
      .selectAll()
      .where('board_id', '=', board)
      // Before the page is cut, because the position of the next one names the last vote.
      .where((builder) =>
        builder.or([
          builder('closed_at', 'is', null),
          builder.not(isHidden('vote.board_id', 'vote.frame_id')),
        ]),
      )
      .$if(after !== null, (query) =>
        query.where((builder) =>
          builder.or([
            builder('started_at', '<', after?.startedAt ?? null),
            builder.and([
              builder('started_at', '=', after?.startedAt ?? null),
              builder('id', '>', after?.id ?? ''),
            ]),
          ]),
        ),
      )
      .orderBy('started_at', 'desc')
      .orderBy('id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    const { items, next } = toPage(
      rows,
      limits.itemsPerPage,
      (vote) => vote,
      ({ started_at: startedAt, id }) => ({ startedAt, id }),
    );
    return { items: await this.describe(board, items), next };
  }

  /** What everybody may know. The question can tell what a hidden frame is about. */
  async describe(board: Id, votes: readonly StoredVote[]): Promise<VoteInfo[]> {
    return this.infosOf(board, await withoutHiddenFrames(this.database, board, votes));
  }

  /** Objects may be gone by now, and nobody learns that they had votes. */
  private async infosOf(board: Id, votes: readonly StoredVote[]): Promise<VoteInfo[]> {
    const ranked = votes.flatMap(({ result }) => result?.ranking.map(({ object }) => object) ?? []);
    const present =
      ranked.length === 0 ? new Set<Id>() : await this.documents.existing(board, ranked);
    return votes.map((vote) => infoOf(vote, present));
  }

  async start(board: Id, session: Session, settings: VoteStart): Promise<VoteInfo> {
    const vote = await this.moderation.control(board, session, ({ transaction, now }) =>
      startVote(transaction, board, settings, { by: session.person.id, at: now }),
    );
    return this.infoOf(board, vote);
  }

  /** Ends the vote before its time. */
  async end(board: Id, session: Session, vote: Id): Promise<VoteInfo> {
    await this.moderation.control(board, session, async ({ transaction, now }) => {
      const open = await openVoteOf(transaction, board);
      if (open?.id !== vote) throw new ProblemException('vote_over');
      await closeVote(transaction, open, now);
    });
    return this.infoOf(board, vote);
  }

  /**
   * Closes the vote if its time is up. Any instance may try this at any time, only one does it. Tells
   * whether it was this one.
   */
  async closeOver(board: Id): Promise<boolean> {
    const version = await this.database.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('board')
        .select('id')
        .where('id', '=', board)
        .forNoKeyUpdate()
        .execute();
      const now = this.clock.now();
      const vote = await openVoteOf(transaction, board);
      if (vote === null || !isOver(vote, now)) return null;
      await closeVote(transaction, vote, now);
      return countWorkshopChange(transaction, board);
    });
    if (version !== null) this.moderation.announce(board, version);
    return version !== null;
  }

  /** Boards with a vote whose time is up. */
  async overdue(now: Date): Promise<Id[]> {
    const rows = await this.database
      .selectFrom('vote')
      .select('board_id as board')
      .where('closed_at', 'is', null)
      .where((builder) =>
        builder.or([
          builder('ends_at', '<=', now),
          builder.and([
            builder('ends_at', 'is', null),
            builder('remaining_ms', 'is', null),
            builder('started_at', '<=', new Date(now.getTime() - longestWithoutEndMs)),
          ]),
          builder.and([
            builder('ends_at', 'is', null),
            builder('started_at', '<=', new Date(now.getTime() - longestPausedMs)),
          ]),
        ]),
      )
      .limit(overdueAtOnce)
      .execute();
    return rows.map(({ board }) => board);
  }

  private async infoOf(board: Id, id: Id): Promise<VoteInfo> {
    const vote = await this.database
      .selectFrom('vote')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    // Whoever has just started or ended it knows the question.
    const [info] = await this.infosOf(board, [vote]);
    if (info === undefined) throw new Error('Every vote has a description');
    return info;
  }
}

/** Needs the lock of the board. */
export async function startVote(
  transaction: Database,
  board: Id,
  { question, perPerson, perObject, frame, guestsMayVote, durationMs, endsAt }: VoteStart,
  { by, at: now }: { readonly by: Id; readonly at: Date },
): Promise<Id> {
  if (endsAt !== null && !isWithinReach(Date.parse(endsAt) - now.getTime())) {
    throw new ProblemException('invalid_request');
  }
  await refuseDuringRound(transaction, board, now);
  if (frame !== null && (await isFrameHidden(transaction, board, frame))) {
    throw new ProblemException('contents_hidden');
  }
  const open = await openVoteOf(transaction, board);
  if (open !== null) {
    if (!isOver(open, now)) throw new ProblemException('vote_running');
    await closeVote(transaction, open, now);
  }
  const time = durationMs === null ? null : endingIn(durationMs, now.getTime());
  // Its own time takes the place of the timer.
  if (time !== null) await changeWorkshop(transaction, board, withoutTimer);
  const id = randomUUID();
  await transaction
    .insertInto('vote')
    .values({
      id,
      board_id: board,
      question,
      per_person: perPerson,
      per_object: perObject,
      frame_id: frame,
      guests_may_vote: guestsMayVote,
      started_at: now,
      ...columnsOf(time ?? { endsAt, remainingMs: null }),
    })
    .execute();
  await recordEvent(transaction, board, { kind: 'vote_started', question }, { by, at: now });
  return id;
}

/** Needs the lock of the board. Tells whether there is an open vote. */
export async function changeVoteTime(
  transaction: Database,
  board: Id,
  change: TimeChange,
  now: Date,
): Promise<boolean> {
  const vote = await openVoteOf(transaction, board);
  if (vote === null) return false;
  if (change === 'end') {
    await closeVote(transaction, vote, now);
    return true;
  }
  const time = changeTime(timeOf(vote), change, now.getTime());
  await transaction.updateTable('vote').set(columnsOf(time)).where('id', '=', vote.id).execute();
  return true;
}

/** Whether there is a vote about one of the frames right now. Needs the lock of the board. */
export async function isVoteIn(
  transaction: Database,
  board: Id,
  frames: ReadonlySet<Id>,
  now: Date,
): Promise<boolean> {
  const vote = await openVoteOf(transaction, board);
  return vote !== null && !isOver(vote, now) && frames.has(vote.frame_id ?? '');
}

/** The open vote or the last closed one. */
export async function latestVoteOf(database: Database, board: Id): Promise<StoredVote | null> {
  const vote = await database
    .selectFrom('vote')
    .selectAll()
    .where('board_id', '=', board)
    .orderBy('started_at', 'desc')
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  return vote ?? null;
}

/** Whether the time is up. The vote may not be closed yet. */
export function isOver(vote: StoredVote, now: Date): boolean {
  if (vote.closed_at !== null) return true;
  if (vote.ends_at !== null) return restOf(timeOf(vote), now.getTime()) === 0;
  const longest = vote.remaining_ms === null ? longestWithoutEndMs : longestPausedMs;
  return now.getTime() - vote.started_at.getTime() >= longest;
}

/** Turns the choices into sums and forgets who has made them. */
async function closeVote(transaction: Database, vote: StoredVote, now: Date): Promise<void> {
  const result = await resultOf(transaction, vote);
  await transaction.deleteFrom('vote_choice').where('vote_id', '=', vote.id).execute();
  await transaction.deleteFrom('vote_done').where('vote_id', '=', vote.id).execute();
  await transaction
    .updateTable('vote')
    .set({
      ...columnsOf(changeTime(timeOf(vote), 'end', now.getTime())),
      closed_at: now,
      result: JSON.stringify(result),
    })
    .where('id', '=', vote.id)
    .execute();
}

/** Waits for everybody who is voting right now and keeps others from starting to. */
async function openVoteOf(transaction: Database, board: Id): Promise<StoredVote | null> {
  const vote = await transaction
    .selectFrom('vote')
    .selectAll()
    .where('board_id', '=', board)
    .where('closed_at', 'is', null)
    .forNoKeyUpdate()
    .executeTakeFirst();
  return vote ?? null;
}

/**
 * Without votes for objects that have left the board. Nobody learns that there were any. Read at once,
 * because somebody's account may be erased meanwhile.
 */
async function resultOf(
  transaction: Database,
  { id, board_id: board }: StoredVote,
): Promise<VoteResult> {
  const { rows } = await sql<VoteResult>`
    with counted as (
      select object_id, person_id, votes from vote_choice
      where vote_id = ${id}::uuid and object_id not in (
        select object_id from deleted_object where board_id = ${board}::uuid
        union all
        select object_id from withheld_object where board_id = ${board}::uuid
      )
    ), ranked as (
      select object_id, sum(votes)::integer as votes from counted group by object_id
    )
    select
      (select coalesce(
        json_agg(json_build_object('object', object_id, 'votes', votes)
          order by votes desc, object_id), '[]') from ranked) as ranking,
      (select count(distinct person_id)::integer from counted) as voters
  `.execute(transaction);
  return rows[0] ?? { ranking: [], voters: 0 };
}

/** An open vote stays, because otherwise nobody could end it. */
export async function withoutHiddenFrames<Vote extends Pick<StoredVote, 'frame_id' | 'closed_at'>>(
  database: Database,
  board: Id,
  votes: readonly Vote[],
): Promise<readonly Vote[]> {
  const isAsked = (vote: Vote): boolean => vote.closed_at !== null && vote.frame_id !== null;
  if (!votes.some(isAsked)) return votes;
  const hidden = await hiddenIds(database, board);
  return votes.filter((vote) => !isAsked(vote) || !hidden.has(vote.frame_id ?? ''));
}

function infoOf(vote: StoredVote, objects: ReadonlySet<Id>): VoteInfo {
  const { result } = vote;
  return {
    id: vote.id,
    question: vote.question,
    perPerson: vote.per_person,
    perObject: vote.per_object,
    frame: vote.frame_id,
    guestsMayVote: vote.guests_may_vote,
    ...timeOf(vote),
    result: result === null ? null : resultAbout(result, objects),
  };
}

/** Objects can leave the board after the vote. More people than votes would show that some are missing. */
function resultAbout({ ranking, voters }: VoteResult, objects: ReadonlySet<Id>): VoteResult {
  const visible = ranking.filter(({ object }) => objects.has(object));
  const given = visible.reduce((sum, { votes }) => sum + votes, 0);
  return { ranking: visible, voters: Math.min(voters, given) };
}

function timeOf({ ends_at: endsAt, remaining_ms: remainingMs }: StoredVote): TimeBox {
  return { endsAt: endsAt?.toISOString() ?? null, remainingMs };
}

function columnsOf({ endsAt, remainingMs }: TimeBox): Pick<StoredVote, 'ends_at' | 'remaining_ms'> {
  return { ends_at: endsAt === null ? null : new Date(endsAt), remaining_ms: remainingMs };
}

function isWithinReach(milliseconds: number): boolean {
  return milliseconds > 0 && milliseconds <= limits.longestVoteMs;
}
