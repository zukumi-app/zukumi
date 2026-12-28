import type { Id, Seq } from './base.ts';
import type { PersonColor } from './colors.ts';
import { limits } from './limits.ts';
import {
  clientMessageSchema,
  serverMessageSchema,
  type ByeReason,
  type ClientMessage,
  type Presence,
  type PresentPerson,
  type ServerMessage,
} from './protocol.ts';
import type { Right } from './rights.ts';

export interface SimulatedPerson {
  account: Id;
  name: string;
  color: PersonColor;
  /** Right at the first connection. Later changes go through the board. */
  right: Right;
}

/**
 * Connection of one browser tab. Messages wait on the way until the test delivers them, which
 * stands for any delay. Closing loses everything that is still on the way.
 */
export interface SimulatedConnection {
  readonly id: Id;
  readonly isOpen: boolean;
  send: (message: ClientMessage) => void;
  /** Lets the instance handle the next message. `false` if none is on the way. */
  deliverToServer: () => boolean;
  /** Hands over the next message for the browser. `null` if none is on the way. */
  deliverToBrowser: () => ServerMessage | null;
  close: () => void;
}

/** The server instance at the other end. */
export interface ConnectionOwner {
  handle: (connection: Connection, message: ClientMessage) => void;
  leave: (connection: Connection) => void;
}

export class Connection implements SimulatedConnection {
  readonly id: Id;
  readonly person: SimulatedPerson;
  isOpen = true;
  presence: Presence = { pointer: null, selection: [], writing: null, moving: null };
  /** `waiting`: asked to load the board again, gets nothing more until the next greeting. */
  phase: 'new' | 'greeted' | 'waiting' = 'new';
  /** Number of the last entry sent, `null` if the browser is not up to date. */
  sentSeq: Seq | null = null;
  readonly #instance: ConnectionOwner;
  #toServer: string[] = [];
  #toBrowser: string[] = [];

  constructor(id: Id, person: SimulatedPerson, instance: ConnectionOwner) {
    this.id = id;
    this.person = person;
    this.#instance = instance;
  }

  send(message: ClientMessage): void {
    if (this.isOpen) this.#toServer.push(JSON.stringify(message));
  }

  deliverToServer(): boolean {
    const text = this.#toServer.shift();
    if (text === undefined) return false;
    const message = clientMessageSchema.safeParse(JSON.parse(text));
    if (message.success && text.length <= limits.messageBytes) {
      this.#instance.handle(this, message.data);
    } else {
      this.sayBye('invalid_message');
    }
    return true;
  }

  deliverToBrowser(): ServerMessage | null {
    const text = this.#toBrowser.shift();
    return text === undefined ? null : serverMessageSchema.parse(JSON.parse(text));
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.#toServer = [];
    this.#toBrowser = [];
    this.#instance.leave(this);
  }

  push(message: ServerMessage): void {
    this.#toBrowser.push(JSON.stringify(message));
  }

  askForReload(): void {
    this.phase = 'waiting';
    this.sentSeq = null;
    this.push({ type: 'reload' });
  }

  /** The reason still reaches the browser, everything sent before as well. */
  sayBye(reason: ByeReason): void {
    this.push({ type: 'bye', reason, retryAfterMs: null });
    this.isOpen = false;
    this.#toServer = [];
    this.#instance.leave(this);
  }

  asPresent(): PresentPerson {
    const { account, name, color } = this.person;
    return { connection: this.id, account, name, color, label: null, presence: this.presence };
  }
}
