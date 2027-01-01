import { can, type ClientMessage, type ServerMessage } from '@zukumi/model';
import { lockBoard } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import type { BoardNumbers } from '../document/documents.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import type { BoardHint } from '../bus/hints.ts';
import { settingsOf } from '../workshop/workshop-store.ts';
import { refused, type HiddenNotes } from './hidden-notes.ts';
import { othersOf, OwnNotes } from './own-notes.ts';
import {
  endOfIncognito,
  incognitoMode,
  phaseAt,
  type IncognitoMode,
  type StoredRound,
} from './round-store.ts';

/** Rare enough that nobody can tell from the numbers who has just written. */
const progressMs = 5_000;
/** Together with the time until the next comparison shorter than an announcement. */
const longestReadMs = 2_000;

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
  /** One for each look that has been asked for and is not over. */
  private readonly lookTimers = new Set<NodeJS.Timeout>();
  /** Those of them that have run out. */
  private readonly lateLooks = new Set<NodeJS.Timeout>();
  private isClosed = false;
  private progress: { readonly message: Progress; readonly at: number } | null = null;

  private readonly room: ExtendedRoom;
  private readonly context: RoundRoomContext;
  private readonly own: OwnNotes;

  constructor(room: ExtendedRoom, context: RoundRoomContext) {
    this.room = room;
    this.context = context;
    this.own = new OwnNotes(context);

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
    const isHiding = round?.shown_at === null;
    await this.own.greet(connection, isHiding ? round : null);
    if (isHiding && this.progress !== null) connection.send(this.progress.message);
  }

  /**
   * The right shown to the browser decides whether it may try at all, so that whoever only looks costs
   * nothing. The one in the database decides about the note.
   */
  async receive(connection: Connection, message: ClientMessage): Promise<void> {
    if (message.type !== 'hidden_note') return;
    const { board, connections } = this.room;
    const { note, origin } = message;
    const result = can(connection.right, 'edit_objects')
      ? await this.context.notes.save(board, connection.session, note, origin)
      : refused(note, 'forbidden');
    this.own.answered(connection, note.round, result, note.content === null);
    connection.send({ type: 'hidden_results', results: [result] });
    const { round } = this;
    if (round?.id !== note.round) return;
    // An older version than the saved one means that another tab was faster.
    if (result.status === 'outdated') await this.own.tell(round, [connection]);
    if (result.status !== 'saved') return;
    await this.own.tell(round, othersOf(round, connection, connections));
  }

  hint({ type }: BoardHint): void {
    if (type === 'workshop') this.context.inBackground(() => this.refresh());
  }

  async compare({ workshopVersion }: BoardNumbers): Promise<void> {
    if (workshopVersion !== this.version) await this.refresh();
    // Timers may be late, and clocks may be set.
    this.keepQuiet();
    const { round } = this;
    if (round?.shown_at === null) await this.own.compare(round, this.room.connections);
    await this.reportProgress(this.context.clock.now());
  }

  rightChanged(): void {
    // Rights are checked with every note.
  }

  left(connection: Connection): void {
    this.own.left(connection);
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.quietTimer);
    for (const timer of this.lookTimers) clearTimeout(timer);
    this.own.close();
  }

  private get round(): StoredRound | null {
    return this.mode?.round ?? null;
  }

  /** A read that has already begun may miss the change, so another one follows. */
  private refresh(): Promise<void> {
    if (this.queued !== null) return this.queued;
    // Counts from here, because an earlier read may hold this one up.
    const patience = setTimeout(() => {
      this.lateLooks.add(patience);
      this.quietUntilRead();
    }, longestReadMs);
    this.lookTimers.add(patience);
    this.queued = this.lane.then(async () => {
      this.queued = null;
      try {
        await this.read();
      } catch (error) {
        this.quietUntilRead();
        throw error;
      } finally {
        clearTimeout(patience);
        this.lookTimers.delete(patience);
        this.lateLooks.delete(patience);
      }
      this.keepQuiet();
    });
    this.lane = this.queued.catch(() => undefined);
    return this.queued;
  }

  /** A round nobody knows of yet may begin before the next look. */
  private quietUntilRead(): void {
    if (!this.isClosed) this.room.setQuiet(true);
  }

  private async read(): Promise<void> {
    const { database } = this.context;
    let look = await this.look(database);
    if (this.mode !== null && look.mode === null) {
      // The next round may be about to be saved, with a start from before the end of this one.
      look = await database.transaction().execute(async (transaction) => {
        await lockBoard(transaction, this.room.board);
        return this.look(transaction);
      });
    }
    const { version, mode } = look;
    if (mode?.round.id !== this.round?.id) this.progress = null;
    this.mode = mode;
    this.version = version;
  }

  private async look(
    database: Database,
  ): Promise<{ readonly version: number; readonly mode: IncognitoMode | null }> {
    const { board } = this.room;
    // Read first, so that a change in between shows up with the next comparison.
    const { version } = await settingsOf(database, board);
    return { version, mode: await incognitoMode(database, board, this.context.clock.now()) };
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
    // A look that is over may have begun before the round that a late one is about to find.
    this.room.setQuiet(now >= begins || this.lateLooks.size > 0);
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
