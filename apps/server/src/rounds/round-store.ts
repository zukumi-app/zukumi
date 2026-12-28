import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Point, type Rect, type RoundArea } from '@zukumi/model';
import {
  changeTime,
  endingIn,
  incognitoAfterRevealMs,
  phaseOf,
  restOf,
  type Incognito,
  type Phase,
  type RoundInfo,
  type RoundSettings,
  type TimeBox,
  type TimeChange,
} from '@zukumi/model/service';
import type { Selectable } from 'kysely';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { RoundTables } from './tables.ts';

export type StoredRound = Selectable<RoundTables['round']>;

/** Everybody can finish a sentence before the round begins. */
const announcementMs = 5_000;

const { format, scale, color } = kinds.note.defaults();

/** The round that is not over yet: announced, running, or revealed and not shown before the time. */
export async function currentRound(
  database: Database,
  board: Id,
  now: Date,
): Promise<StoredRound | null> {
  const round = await database
    .selectFrom('round')
    .selectAll()
    .where('board_id', '=', board)
    .where((builder) =>
      builder.or([builder('shown_at', 'is', null), builder('shown_at', '>', now)]),
    )
    .orderBy('starts_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return round ?? null;
}

/** Hides who works where, also after a reveal, and goes on without a gap from one round to the next. */
export interface IncognitoMode {
  /** The last one, which may only be announced yet. */
  readonly round: StoredRound;
  /** The last one that has begun. Its rule about names holds for new notes. */
  readonly begun: StoredRound | null;
  readonly begins: Date;
}

export async function incognitoMode(
  database: Database,
  board: Id,
  now: Date,
): Promise<IncognitoMode | null> {
  const earliest = new Date(now.getTime() - incognitoAfterRevealMs);
  const rounds = await database
    .selectFrom('round')
    .selectAll()
    .where('board_id', '=', board)
    .where('turned_off_at', 'is', null)
    .where((builder) =>
      builder.or([builder('shown_at', 'is', null), builder('shown_at', '>', earliest)]),
    )
    .orderBy('starts_at', 'desc')
    .execute();
  const [round, oldest] = [rounds[0], rounds.at(-1)];
  if (round === undefined || oldest === undefined) return null;
  return {
    round,
    begun: rounds.find(({ starts_at: startsAt }) => startsAt <= now) ?? null,
    begins: oldest.starts_at,
  };
}

/** Until the mode is turned off, nothing may bring a person together with an object. */
export async function refuseWhileIncognito(
  transaction: Database,
  board: Id,
  now: Date,
): Promise<void> {
  if ((await incognitoMode(transaction, board, now)) !== null) {
    throw new ProblemException('round_running');
  }
}

/** Needs the lock of the board. */
export async function turnOffIncognito(transaction: Database, board: Id, now: Date): Promise<void> {
  await transaction
    .updateTable('round')
    .set({ turned_off_at: now })
    .where('board_id', '=', board)
    .where('turned_off_at', 'is', null)
    .where('shown_at', '<=', now)
    .execute();
}

/** `null` before the notes of the last round are shown. */
export function endOfIncognito({ round: { shown_at: shownAt } }: IncognitoMode): Date | null {
  return shownAt === null ? null : new Date(shownAt.getTime() + incognitoAfterRevealMs);
}

export function describeIncognito(mode: IncognitoMode): Incognito {
  return {
    round: mode.round.id,
    center: mode.round.pointers_at,
    startsAt: mode.begins.toISOString(),
    endsAt: endOfIncognito(mode)?.toISOString() ?? null,
  };
}

/** What everybody may know about the current round. */
export async function infoOf(database: Database, board: Id, now: Date): Promise<RoundInfo | null> {
  const round = await currentRound(database, board, now);
  return round === null ? null : describeRound(round);
}

/**
 * Votes, comments, versions and copies rest from the announcement until the notes are shown. Needs a
 * lock that also the start of a round takes: the one of the board or of the open vote.
 */
export async function refuseDuringRound(
  transaction: Database,
  board: Id,
  now: Date,
): Promise<void> {
  if ((await currentRound(transaction, board, now)) !== null) {
    throw new ProblemException('round_running');
  }
}

/** The present place of a frame or a part of the board, or where rows begin on the whole board. */
export type RoundPlace = { rect: Rect; from: null } | { rect: null; from: Point | null };

/** Needs the lock of the board. */
export async function insertRound(
  transaction: Database,
  board: Id,
  {
    settings: { area, durationMs, names, others, look, center },
    place: { rect, from },
    now,
  }: { readonly settings: RoundSettings; readonly place: RoundPlace; readonly now: Date },
): Promise<void> {
  await refuseDuringRound(transaction, board, now);
  // Whoever is voting right now is done before the round exists, and everybody else sees it.
  await transaction
    .selectFrom('vote')
    .select('id')
    .where('board_id', '=', board)
    .where('closed_at', 'is', null)
    .forUpdate()
    .execute();
  const startsAt = new Date(now.getTime() + announcementMs);
  const time =
    durationMs === null
      ? { endsAt: null, remainingMs: null }
      : endingIn(durationMs, startsAt.getTime());
  const isAnonymous = names === 'anonymous';
  await transaction
    .insertInto('round')
    .values({
      id: randomUUID(),
      board_id: board,
      frame_id: area.type === 'frame' ? area.frame : null,
      rect: rect === null ? null : JSON.stringify(rect),
      rows_from: from === null ? null : JSON.stringify(from),
      pointers_at: JSON.stringify(center),
      names,
      // A sheet would show where somebody is writing, and a colour could tell who it is.
      others: isAnonymous ? 'count' : others,
      look: isAnonymous ? JSON.stringify(look ?? { format, scale, color }) : null,
      starts_at: startsAt,
      duration_ms: durationMs,
      ...columnsOf(time),
    })
    .execute();
}

/** Needs the lock of the board. Tells whether there is a round whose time it has changed. */
export async function changeRoundTime(
  transaction: Database,
  board: Id,
  change: TimeChange,
  now: Date,
): Promise<boolean> {
  const round = await currentRound(transaction, board, now);
  if (round === null) return false;
  const time = timeOf(round);
  // Without limit a round has no time to change, only an end.
  if (change !== 'end' && restOf(time, now.getTime()) === null) return false;
  await writeTime(transaction, round, changeTime(time, change, now.getTime()), now);
  return true;
}

/** Stops the countdown. The round goes on without an end. */
export async function continueRound(
  transaction: Database,
  round: StoredRound,
  now: Date,
): Promise<void> {
  await writeTime(transaction, round, { endsAt: null, remainingMs: null }, now);
}

async function writeTime(
  transaction: Database,
  round: StoredRound,
  time: TimeBox,
  now: Date,
): Promise<void> {
  // The browsers have locked their input, and an instance may already be revealing the notes.
  if (phaseAt(round, now) === 'revealing') {
    throw new ProblemException('round_over');
  }
  await transaction.updateTable('round').set(columnsOf(time)).where('id', '=', round.id).execute();
}

export function phaseAt(round: StoredRound, now: Date): Phase {
  return phaseOf(describeRound(round), now.getTime());
}

export function areaOf({ rect, frame_id: frame, rows_from: from }: StoredRound): RoundArea {
  return rect === null ? { rect, frame: null, from } : { rect, frame };
}

function describeArea({ frame_id: frame, rect }: StoredRound): RoundInfo['area'] {
  if (rect === null) return { type: 'board' };
  return frame === null ? { type: 'view', rect } : { type: 'frame', frame, rect };
}

export function describeRound(round: StoredRound): RoundInfo {
  const { id, names, others, look, duration_ms: durationMs } = round;
  return {
    id,
    area: describeArea(round),
    names,
    others,
    look,
    durationMs,
    ...timeOf(round),
    startsAt: round.starts_at.toISOString(),
    shownAt: round.shown_at?.toISOString() ?? null,
  };
}

function timeOf({ ends_at: endsAt, remaining_ms: remainingMs }: StoredRound): TimeBox {
  return { endsAt: endsAt?.toISOString() ?? null, remainingMs };
}

function columnsOf({
  endsAt,
  remainingMs,
}: TimeBox): Pick<StoredRound, 'ends_at' | 'remaining_ms'> {
  return { ends_at: endsAt === null ? null : new Date(endsAt), remaining_ms: remainingMs };
}
