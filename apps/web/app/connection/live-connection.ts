import {
  PROTOCOL_VERSION,
  readObjects,
  serverMessageSchema,
  type ByeReason,
  type ClientMessage,
  type ServerMessage,
  type Stand,
  type Unreadable,
} from '@zukumi/model';
import { reconnectDelay } from './reconnect-delay';

export interface Socket {
  send: (text: string) => void;
  close: () => void;
}

export interface SocketEvents {
  opened: () => void;
  received: (text: string) => void;
  /** Called once, also after a failed attempt. */
  closed: () => void;
}

export type OpenSocket = (events: SocketEvents) => Socket;

/** Reasons that waiting does not change. */
export type FinalReason = Extract<
  ByeReason,
  'signed_out' | 'no_access' | 'protocol_unsupported' | 'too_many_connections' | 'board_full'
>;

export type ConnectionState =
  | { readonly type: 'connecting' }
  /** The board is up to date, changes may be sent. */
  | { readonly type: 'live' }
  /** `isSilent` if nothing was heard for so long that the connection counts as gone already. */
  | { readonly type: 'waiting'; readonly isSilent?: true }
  | { readonly type: 'ended'; readonly reason: FinalReason };

export interface LiveConnectionOptions {
  readonly openSocket: OpenSocket;
  stand: () => Stand;
  /** Throws if the message does not fit. The connection then starts over. */
  receive: (message: ServerMessage & Unreadable) => void;
  stateChanged: (state: ConnectionState) => void;
  /**
   * Asks why the server refuses this browser. Returns the reason if waiting does not change it, and
   * `null` if another attempt can succeed.
   */
  explainRefusal: () => Promise<FinalReason | null>;
  random: () => number;
}

/** The server says something at least every four seconds. */
const longestSilence = 10_000;
/** The server can go on sending signs of life although it never gets to the board. */
const longestArrival = 30_000;
/** Only a connection that lasted counts as a success. */
const provenAfter = 5_000;
const finalReasons: readonly ByeReason[] = [
  'signed_out',
  'no_access',
  'protocol_unsupported',
  'too_many_connections',
  'board_full',
];

/** Keeps a board connected: greets, notices silence and tries again with growing pauses. */
export class LiveConnection {
  state: ConnectionState = { type: 'waiting' };
  readonly #options: LiveConnectionOptions;
  #socket: Socket | null = null;
  #attempt = 0;
  /** Rises with every socket, so that a late answer about an earlier one can be told apart. */
  #sockets = 0;
  #isStopped = false;
  #liveSince: number | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #silence: ReturnType<typeof setTimeout> | undefined;
  #arrival: ReturnType<typeof setTimeout> | undefined;

  constructor(options: LiveConnectionOptions) {
    this.#options = options;
  }

  /** Connects at once, also instead of a pause or after the end. */
  connect(): void {
    if (this.#socket !== null) return;
    this.#isStopped = false;
    clearTimeout(this.#retry);
    this.#sockets += 1;
    this.#setState({ type: 'connecting' });
    let hasOpened = false;
    const isCurrent = (): boolean => this.#socket === socket;
    const socket = this.#options.openSocket({
      opened: () => {
        if (!isCurrent()) return;
        hasOpened = true;
        this.#listen();
        const { stand } = this.#options;
        this.#write({ type: 'hello', protocol: PROTOCOL_VERSION, stand: stand() });
      },
      received: (text) => {
        if (isCurrent()) this.#read(text);
      },
      closed: () => {
        if (!isCurrent()) return;
        if (hasOpened) this.#lose();
        else void this.#refused();
      },
    });
    this.#socket = socket;
    this.#listen();
    this.#arrival = setTimeout(() => {
      this.#lose();
    }, longestArrival);
  }

  /** Like connecting, but whoever has stopped the connection also decides when it goes on. */
  reconnect(): void {
    if (!this.#isStopped) this.connect();
  }

  send(message: Exclude<ClientMessage, { type: 'hello' }>): void {
    if (this.state.type === 'live') this.#write(message);
  }

  /** Gives up this connection and tries again after a pause. */
  startOver(): void {
    this.#isStopped = false;
    this.#lose();
  }

  /** Ends the connection for a reason that waiting does not change. */
  end(reason: FinalReason): void {
    clearTimeout(this.#retry);
    this.#drop();
    this.#setState({ type: 'ended', reason });
  }

  /** Ends the connection without another attempt. */
  stop(): void {
    this.#isStopped = true;
    this.#drop();
    clearTimeout(this.#retry);
    this.state = { type: 'waiting' };
  }

  #write(message: ClientMessage): void {
    this.#socket?.send(JSON.stringify(message));
  }

  #read(text: string): void {
    this.#listen();
    const parsed = parse(text);
    if (parsed === 'unknown') return;
    if (parsed === 'invalid') {
      this.#lose();
      return;
    }
    if (parsed.type === 'bye') {
      this.#sayGoodbye(parsed.reason, parsed.retryAfterMs);
      return;
    }
    try {
      this.#options.receive(parsed);
    } catch {
      // Something is missing in between. A new greeting brings the difference.
      this.#lose();
      return;
    }
    if (parsed.type === 'catch_up') {
      clearTimeout(this.#arrival);
      this.#liveSince = Date.now();
      this.#setState({ type: 'live' });
    }
  }

  #sayGoodbye(reason: ByeReason, retryAfterMs: number | null): void {
    if (reason === 'signed_out') {
      // The person may have signed in again in another tab.
      void this.#refused();
    } else if (isFinal(reason)) this.end(reason);
    else {
      this.#lose(retryAfterMs ?? undefined);
    }
  }

  async #refused(): Promise<void> {
    this.#lose();
    const refused = this.#sockets;
    const reason = await this.#options.explainRefusal();
    if (reason === null || this.#isStopped || this.#sockets !== refused) return;
    this.end(reason);
  }

  #lose(delay?: number, isSilent = false): void {
    const { random } = this.#options;
    const hasProven = this.#liveSince !== null && Date.now() - this.#liveSince >= provenAfter;
    if (hasProven) this.#attempt = 0;
    this.#drop();
    const pause = delay ?? reconnectDelay(this.#attempt, random());
    this.#attempt += 1;
    this.#setState({ type: 'waiting', ...(isSilent && { isSilent }) });
    this.#retry = setTimeout(() => {
      this.connect();
    }, pause);
  }

  #drop(): void {
    clearTimeout(this.#silence);
    clearTimeout(this.#arrival);
    this.#liveSince = null;
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }

  #listen(): void {
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => {
      this.#lose(undefined, true);
    }, longestSilence);
  }

  #setState(state: ConnectionState): void {
    this.state = state;
    this.#options.stateChanged(state);
  }
}

function isFinal(reason: ByeReason): reason is FinalReason {
  return finalReasons.includes(reason);
}

const knownTypes = new Set<unknown>(
  serverMessageSchema.options.flatMap(({ shape }) => [...shape.type.values]),
);

/** A newer server may send types this version does not know. They do no harm. */
function parse(text: string): (ServerMessage & Unreadable) | 'unknown' | 'invalid' {
  try {
    const value: unknown = JSON.parse(text);
    const message = readObjects(serverMessageSchema, value);
    if (message !== null) return message;
    const isForeign =
      typeof value === 'object' && value !== null && 'type' in value && !knownTypes.has(value.type);
    return isForeign ? 'unknown' : 'invalid';
  } catch {
    return 'invalid';
  }
}
