import { randomUUID } from 'node:crypto';
import type { ByeReason, Id, Presence, PresentPerson, Right, ServerMessage } from '@zukumi/model';
import type { Session } from '../identity/sessions.ts';
import { ByteBudget } from './byte-budget.ts';
import { MessageBudget } from './message-budget.ts';

const silenceMs = 4_000;
/** Holds the largest catch-up. Whoever is further behind has to connect again. */
const largestBacklogBytes = 32 * 1024 * 1024;

/** What others see of somebody who is only there. */
export const nothingShown: Presence = { pointer: null, selection: [], writing: null, moving: null };

/** `waiting`: no `hello` yet. `live`: gets every new entry. `ended`: said goodbye. */
type Phase = 'waiting' | 'greeting' | 'live' | 'ended';

/** What a connection needs of a socket. */
export interface ConnectionSocket {
  readonly OPEN: number;
  readonly readyState: number;
  readonly bufferedAmount: number;
  readonly on: (event: 'pong', listener: () => void) => unknown;
  readonly send: (data: Buffer, options: { readonly binary: boolean }) => void;
  readonly pause: () => void;
  readonly resume: () => void;
  readonly ping: () => void;
  readonly close: (code: number) => void;
  readonly terminate: () => void;
}

/** One browser tab on one board. */
export class Connection {
  readonly id: Id = randomUUID();
  readonly budget = new MessageBudget(() => performance.now());
  private currentPhase: Phase = 'waiting';
  private goodbye: ByeReason | null = null;
  private hasAnswered = true;
  private checksWhileWaiting = 0;
  private readonly bytes = new ByteBudget(() => performance.now());
  private readingTimer: NodeJS.Timeout | undefined;
  private readonly aliveTimer: NodeJS.Timeout;
  private readonly released = Promise.withResolvers<undefined>();

  private readonly socket: ConnectionSocket;
  readonly session: Session;
  right: Right;

  constructor(
    socket: ConnectionSocket,
    session: Session,
    /** For showing only. Every change is checked against the database. */
    right: Right,
  ) {
    this.socket = socket;
    this.session = session;
    this.right = right;

    this.aliveTimer = setInterval(() => {
      this.send({ type: 'alive' });
    }, silenceMs);
    socket.on('pong', () => {
      this.hasAnswered = true;
    });
  }

  get phase(): Phase {
    return this.currentPhase;
  }

  /** Why the server has ended the connection, or `null` if it has not. */
  get endedBecause(): ByeReason | null {
    return this.goodbye;
  }

  get account(): Id {
    return this.session.person.id;
  }

  /** Resolves when the socket is closed. */
  get closed(): Promise<undefined> {
    return this.released.promise;
  }

  asPerson(presence: Presence = nothingShown): PresentPerson {
    const { id: account, ...person } = this.session.person;
    return { connection: this.id, account, ...person, presence };
  }

  enter(phase: Exclude<Phase, 'ended'>): void {
    if (this.currentPhase !== 'ended') this.currentPhase = phase;
  }

  send(message: ServerMessage): void {
    this.sendEncoded(encode(message));
  }

  /** For messages that go to many people and are encoded only once. */
  sendEncoded(message: Buffer): void {
    if (this.phase === 'ended' || this.socket.readyState !== this.socket.OPEN) return;
    if (this.socket.bufferedAmount > largestBacklogBytes) {
      this.drop();
      return;
    }
    this.socket.send(message, { binary: false });
    this.aliveTimer.refresh();
  }

  /**
   * Has to be called with the size of every message before it is read. Whoever sends too much has to
   * wait: the server stops reading, and what is on its way stays with the network and the browser.
   */
  received(bytes: number): void {
    // An answer to a ping may be stuck behind all of this.
    this.hasAnswered = true;
    const pause = this.bytes.spend(bytes);
    if (pause === 0) return;
    this.socket.pause();
    clearTimeout(this.readingTimer);
    this.readingTimer = setTimeout(() => {
      this.socket.resume();
    }, pause);
  }

  /** Says why the connection ends. Without a time, the browser does not come back by itself. */
  end(reason: ByeReason, retryAfterMs: number | null): void {
    if (this.phase === 'ended') return;
    this.send({ type: 'bye', reason, retryAfterMs });
    this.currentPhase = 'ended';
    this.goodbye = reason;
    // Without reading, the end of the other side would never arrive.
    clearTimeout(this.readingTimer);
    this.socket.resume();
    this.socket.close(1000);
  }

  /** Ends without a reason, so that the browser connects again and repeats what is unconfirmed. */
  drop(): void {
    this.currentPhase = 'ended';
    this.socket.terminate();
  }

  /** Drops the connection if nobody has answered since the last call or nobody ever says hello. */
  checkResponse(): void {
    this.checksWhileWaiting = this.phase === 'waiting' ? this.checksWhileWaiting + 1 : 0;
    if (!this.hasAnswered || this.checksWhileWaiting > 1) {
      this.drop();
      return;
    }
    this.hasAnswered = false;
    this.socket.ping();
  }

  /** Has to be called when the socket is closed. */
  release(): void {
    this.currentPhase = 'ended';
    clearTimeout(this.readingTimer);
    clearInterval(this.aliveTimer);
    this.released.resolve(undefined);
  }
}

export function encode(message: ServerMessage): Buffer {
  return Buffer.from(JSON.stringify(message));
}
