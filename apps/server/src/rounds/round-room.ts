import { can, type ClientMessage, type ServerMessage } from '@zukumi/model';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import type { BoardNumbers } from '../document/documents.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import type { BoardHint } from '../bus/hints.ts';
import { settingsOf } from '../workshop/workshop-store.ts';
import { refused, type HiddenNotes } from './hidden-notes.ts';
import { ownerIn } from './owner.ts';
import {
  endOfIncognito,
  incognitoMode,
  phaseAt,
  type IncognitoMode,
  type StoredRound,
} from './round-store.ts';

/** Rare enough that nobody can tell from the numbers who has just written. */
const progressMs = 5_000;

type Progress = Extract<ServerMessage, { type: 'round_progress' }>;

export interface RoundRoomContext {
  readonly clock: Clock;
  readonly database: Database;
  readonly notes: HiddenNotes;
  /** Runs something nobody waits for. */
  inBackground: (task: () => Promise<void>) => void;
}

/** Keeps a board quiet until the mode ends, and gives everybody their own hidden notes. */
export class RoundRoom implements RoomExtension {
  readonly accepts = ['hidden_note'] as const;
  /** Number of the workshop the round was read with. `null` until then. */
  private version: number | null = null;
  /** Outlasts the reveal, so that everybody can read first. */
  private mode: IncognitoMode | null = null;
  private lane: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;
  private quietTimer: NodeJS.Timeout | undefined;
  private isClosed = false;
  private progress: { readonly message: Progress; readonly at: number } | null = null;

  private readonly room: ExtendedRoom;
  private readonly context: RoundRoomContext;

  constructor(room: ExtendedRoom, context: RoundRoomContext) {
    this.room = room;
    this.context = context;

    // Until it is known whether a round is running, nothing may leave the board.
    room.setQuiet(true);
    context.inBackground(() => this.refresh());
  }

  async ready(): Promise<void> {
    // The first read has begun together with the room. It is only repeated if it has failed.
    await this.lane;
    if (this.version === null) await this.refresh();
  }

  async greeted(connection: Connection): Promise<void> {
    const { round } = this;
    if (round?.shown_at !== null) return;
    connection.send(await this.ownNotes(round, connection));
    if (this.progress !== null) connection.send(this.progress.message);
  }

  /**
   * The right shown to the browser decides whether it may try at all, so that whoever only looks costs
   * nothing. The one in the database decides about the note.
   */
  async receive(connection: Connection, message: ClientMessage): Promise<void> {
    if (message.type !== 'hidden_note') return;
    const { board, connections } = this.room;
    const { note } = message;
    const result = can(connection.right, 'edit_objects')
      ? await this.context.notes.save(board, connection.session, note)
      : refused(note, 'forbidden');
    connection.send({ type: 'hidden_results', results: [result] });
    const { round } = this;
    if (round?.id !== note.round) return;
    // An older version than the saved one means that another tab was faster.
    if (result.status === 'outdated') connection.send(await this.ownNotes(round, connection));
    if (result.status !== 'saved') return;
    const owner = ownerIn(round, connection.session);
    const others = [...connections].filter(
      (other) =>
        other !== connection &&
        other.phase === 'live' &&
        ownerIn(round, other.session).equals(owner),
    );
    if (others.length === 0) return;
    const news = await this.ownNotes(round, connection);
    for (const other of others) other.send(news);
  }

  hint({ type }: BoardHint): void {
    if (type === 'workshop') this.context.inBackground(() => this.refresh());
  }

  async compare({ workshopVersion }: BoardNumbers): Promise<void> {
    if (workshopVersion !== this.version) await this.refresh();
    // Timers may be late, and clocks may be set.
    this.keepQuiet();
    await this.reportProgress(this.context.clock.now());
  }

  rightChanged(): void {
    // Rights are checked with every note.
  }

  left(): void {
    // Notes belong to people, not to connections.
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.quietTimer);
  }

  private get round(): StoredRound | null {
    return this.mode?.round ?? null;
  }

  private async ownNotes(round: StoredRound, { session }: Connection): Promise<ServerMessage> {
    const { notes } = this.context;
    return {
      type: 'own_hidden_notes',
      round: round.id,
      notes: await notes.ownOf(round, session),
      isDone: await notes.isDone(round, session),
    };
  }

  /** A read that has already begun may miss the change, so another one follows. */
  private refresh(): Promise<void> {
    this.queued ??= this.lane.then(() => {
      this.queued = null;
      return this.read();
    });
    this.lane = this.queued.catch(() => undefined);
    return this.queued;
  }

  private async read(): Promise<void> {
    const { clock, database } = this.context;
    const { board } = this.room;
    // Read first, so that a change in between shows up with the next comparison.
    const { version } = await settingsOf(database, board);
    const mode = await incognitoMode(database, board, clock.now());
    if (mode?.round.id !== this.round?.id) this.progress = null;
    this.mode = mode;
    this.version = version;
    this.keepQuiet();
  }

  /**
   * Follows the clock from here on. Nobody else has to tell when the quiet begins or ends. It only ends
   * after another look, because the next round may have been announced just before.
   */
  private keepQuiet(): void {
    clearTimeout(this.quietTimer);
    if (this.isClosed) return;
    const now = this.context.clock.now().getTime();
    const { begins, ends } = quietTimesOf(this.mode);
    if (now >= ends) {
      this.context.inBackground(() => this.refresh());
      return;
    }
    this.room.setQuiet(now >= begins);
    const next = [begins, ends].find((time) => time > now);
    if (next === undefined || next === Infinity) return;
    this.quietTimer = setTimeout(() => {
      this.keepQuiet();
    }, next - now);
  }

  private async reportProgress(now: Date): Promise<void> {
    const { round, progress } = this;
    if (round?.shown_at !== null || phaseAt(round, now) === 'announced') return;
    if (progress !== null && now.getTime() - progress.at < progressMs) return;
    const present = this.room.everyone().map(({ account }) => account);
    const message = await this.context.notes.progressOf(round, present);
    this.progress = { message, at: now.getTime() };
    if (JSON.stringify(message) !== JSON.stringify(progress?.message)) this.room.broadcast(message);
  }
}

function quietTimesOf(mode: IncognitoMode | null): { begins: number; ends: number } {
  if (mode === null) return { begins: Infinity, ends: Infinity };
  return { begins: mode.begins.getTime(), ends: endOfIncognito(mode)?.getTime() ?? Infinity };
}
