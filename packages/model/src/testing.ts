import { acceptedResult, applyTransaction, extendChain } from './apply.ts';
import { type Id, type Seq, type Stand } from './base.ts';
import { type PersonColor } from './colors.ts';
import { limits } from './limits.ts';
import { type BoardDocument, type BoardObject, type BoardState } from './objects.ts';
import { type AcceptedResult, type Entry, type Transaction } from './operations.ts';
import {
  clientMessageSchema,
  PROTOCOL_VERSION,
  serverMessageSchema,
  type ByeReason,
  type ClientMessage,
  type Presence,
  type PresentPerson,
  type ServerMessage,
} from './protocol.ts';
import { type TextField } from './rich-text.ts';
import { type Right } from './rights.ts';
import { type TransactionRule } from './rules/rule.ts';
import { applyServerChange, type ServerOperation } from './server-change.ts';
import { followEntries, yjsTextMerger } from './text/index.ts';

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
  send(message: ClientMessage): void;
  /** Lets the instance handle the next message. `false` if none is on the way. */
  deliverToServer(): boolean;
  /** Hands over the next message for the browser. `null` if none is on the way. */
  deliverToBrowser(): ServerMessage | null;
  close(): void;
}

/** One board on several server instances with a common database. */
export interface BoardSimulation {
  /** What the database holds. */
  readonly state: BoardState;
  readonly entries: readonly Entry[];
  readonly results: ReadonlyMap<Id, AcceptedResult>;
  /** Answer of the document route. */
  document(): BoardDocument;
  connect(instance: number, person: SimulatedPerson): SimulatedConnection;
  /** An instance changes the board by itself and tells its browsers. */
  change(instance: number, operations: readonly ServerOperation[], shownAt?: string): Entry;
  /** The instance learns what others have saved and tells its browsers. */
  synchronise(instance: number): void;
  /** The instance fails and starts again: its connections and its memory are lost. */
  restart(instance: number): void;
  /** A right of `none` ends the connections of the account. */
  changeRight(account: Id, right: Right): void;
  /** What happens to a board after a backup has been restored. */
  startNewEpoch(): void;
}

export interface SimulationOptions {
  now(): number;
  newId(): Id;
  instances?: number;
  /** Images stored for the board. */
  media?: ReadonlySet<Id>;
  /** Asked again for every transaction. */
  rules?(actor: Id): readonly TransactionRule[];
}

/** Server without network and database, with the same rules as the real one. */
export function createSimulation(options: SimulationOptions): BoardSimulation {
  return new Simulation(options);
}

const epochJump = 1_000_000;

class Simulation implements BoardSimulation {
  readonly entries: Entry[] = [];
  readonly results = new Map<Id, AcceptedResult>();
  readonly deleted = new Map<Id, { seq: Seq; object: BoardObject }>();
  readonly rights = new Map<Id, Right>();
  readonly removedTexts = new Map<string, TextField>();
  state: BoardState;
  readonly #options: SimulationOptions;
  readonly #instances: Instance[];

  constructor(options: SimulationOptions) {
    this.#options = options;
    this.state = { epoch: options.newId(), seq: 0, objects: new Map() };
    this.#instances = Array.from({ length: options.instances ?? 2 }, () => new Instance(this));
  }

  get connections(): Connection[] {
    return this.#instances.flatMap((instance) => [...instance.connections]);
  }

  get media(): ReadonlySet<Id> {
    return this.#options.media ?? new Set();
  }

  rulesFor(actor: Id): readonly TransactionRule[] {
    return this.#options.rules?.(actor) ?? [];
  }

  get serverTime(): string {
    return new Date(this.#options.now()).toISOString();
  }

  document(): BoardDocument {
    const { epoch, seq, objects } = this.state;
    return copyOf({ epoch, seq, objects: [...objects.values()] });
  }

  connect(instance: number, person: SimulatedPerson): SimulatedConnection {
    if (!this.rights.has(person.account)) this.rights.set(person.account, person.right);
    return this.#instance(instance).connect(this.#options.newId(), person);
  }

  change(instance: number, operations: readonly ServerOperation[], shownAt?: string): Entry {
    return this.#instance(instance).change(this.#options.newId(), operations, shownAt);
  }

  synchronise(instance: number): void {
    this.#instance(instance).synchronise();
  }

  restart(instance: number): void {
    this.#instance(instance).restart();
  }

  changeRight(account: Id, right: Right): void {
    this.rights.set(account, right);
    for (const connection of this.connections) {
      if (connection.person.account !== account) continue;
      if (right === 'none') connection.sayBye('no_access');
      else connection.push({ type: 'access', right });
    }
  }

  startNewEpoch(): void {
    this.state = {
      epoch: this.#options.newId(),
      seq: this.state.seq + epochJump,
      objects: this.state.objects,
    };
    for (const instance of this.#instances) instance.reload();
  }

  save(
    state: BoardState,
    entry: Entry,
    result: AcceptedResult,
    deleted: readonly BoardObject[],
  ): void {
    this.state = state;
    this.entries.push(copyOf(entry));
    this.results.set(result.transaction, result);
    for (const operation of entry.operations) {
      if (operation.op === 'create') this.deleted.delete(operation.object.id);
    }
    for (const object of deleted) this.deleted.set(object.id, { seq: entry.seq, object });
  }

  entriesAfter(seq: Seq): Entry[] {
    return this.entries.filter((entry) => entry.seq > seq);
  }

  #instance(index: number): Instance {
    const instance = this.#instances[index];
    if (instance === undefined) throw new RangeError('There is no such instance');
    return instance;
  }
}

class Instance {
  readonly connections = new Set<Connection>();
  readonly #board: Simulation;
  #state: BoardState;

  constructor(board: Simulation) {
    this.#board = board;
    this.#state = board.state;
  }

  connect(id: Id, person: SimulatedPerson): Connection {
    const connection = new Connection(id, person, this);
    this.connections.add(connection);
    return connection;
  }

  synchronise(): void {
    this.#state = followEntries(this.#state, this.#board.entriesAfter(this.#state.seq));
    for (const connection of this.connections) this.#sendEntries(connection);
  }

  change(transaction: Id, operations: readonly ServerOperation[], shownAt?: string): Entry {
    this.synchronise();
    const { state, entry, deleted } = applyServerChange(this.#state, operations, {
      transaction,
      ...(shownAt !== undefined && { shownAt }),
    });
    this.#state = state;
    this.#board.save(state, entry, acceptedResult(entry, []), deleted);
    for (const connection of this.connections) this.#sendEntries(connection);
    return entry;
  }

  restart(): void {
    for (const connection of [...this.connections]) connection.close();
    this.reload();
  }

  reload(): void {
    this.#state = this.#board.state;
    for (const connection of this.connections) connection.askForReload();
  }

  handle(connection: Connection, message: ClientMessage): void {
    switch (message.type) {
      case 'hello':
        this.#welcome(connection, message.protocol, message.stand);
        break;
      case 'transactions':
        this.#save(connection, message.transactions);
        break;
      case 'presence':
        connection.presence = message.presence;
        this.#tellEveryone({
          type: 'presence',
          joined: [],
          changed: [{ connection: connection.id, presence: message.presence }],
          left: [],
        });
        break;
    }
  }

  leave(connection: Connection): void {
    this.connections.delete(connection);
    if (connection.phase === 'new') return;
    this.#tellEveryone({
      type: 'presence',
      joined: [],
      changed: [],
      left: [connection.id],
    });
  }

  #welcome(connection: Connection, protocol: number, stand: Stand): void {
    if (protocol !== PROTOCOL_VERSION) {
      connection.sayBye('protocol_unsupported');
      return;
    }
    connection.phase = 'greeted';
    connection.push({
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      connection: connection.id,
      right: this.#rightOf(connection),
      serverTime: this.#board.serverTime,
      people: this.#board.connections
        .filter(({ phase }) => phase !== 'new')
        .map((each) => each.asPresent()),
    });
    this.#bringUpToDate(connection, stand);
    this.#tellEveryone({
      type: 'presence',
      joined: [connection.asPresent()],
      changed: [],
      left: [],
    });
  }

  #bringUpToDate(connection: Connection, stand: Stand): void {
    this.synchronise();
    if (stand.epoch !== this.#state.epoch || stand.seq > this.#state.seq) {
      connection.askForReload();
      return;
    }
    connection.push({
      type: 'catch_up',
      stand: { epoch: this.#state.epoch, seq: this.#state.seq },
      objects: [...this.#state.objects.values()].filter((object) =>
        hasChangedAfter(object, stand.seq),
      ),
      deleted: [...this.#board.deleted.values()]
        .filter(({ seq }) => seq > stand.seq)
        .map(({ object }) => object.id),
    });
    connection.sentSeq = this.#state.seq;
  }

  #save(connection: Connection, transactions: readonly Transaction[]): void {
    this.synchronise();
    const chain = new Map<string, Seq>();
    const results = transactions.map((transaction) => {
      const saved = this.#board.results.get(transaction.id);
      if (saved !== undefined) {
        const entry = this.#board.entries.find(({ seq }) => seq === saved.seq);
        if (entry !== undefined) extendChain(chain, entry);
        return saved;
      }
      const applied = applyTransaction(this.#state, transaction, {
        right: this.#rightOf(connection),
        actor: connection.person.account,
        text: yjsTextMerger,
        deleted: new Map(
          [...this.#board.deleted].map(([id, { object }]): [Id, BoardObject] => [id, object]),
        ),
        chain,
        rules: this.#board.rulesFor(connection.person.account),
        media: this.#board.media,
        accounts: new Set(this.#board.rights.keys()),
        removedTexts: this.#board.removedTexts,
        objectLimit: limits.objectsPerBoard,
      });
      if ('entry' in applied) {
        this.#state = applied.state;
        this.#board.save(applied.state, applied.entry, applied.result, applied.deleted);
        for (const [key, text] of applied.removedTexts) this.#board.removedTexts.set(key, text);
      }
      return applied.result;
    });
    for (const each of this.connections) this.#sendEntries(each);
    connection.push({ type: 'results', results });
  }

  #sendEntries(connection: Connection): void {
    if (connection.sentSeq === null || connection.sentSeq === this.#state.seq) return;
    connection.push({
      type: 'entries',
      entries: this.#board.entriesAfter(connection.sentSeq),
    });
    connection.sentSeq = this.#state.seq;
  }

  #rightOf({ person }: Connection): Right {
    return this.#board.rights.get(person.account) ?? 'none';
  }

  /** One message for all, as the real server encodes it only once. */
  #tellEveryone(message: ServerMessage): void {
    for (const each of this.#board.connections) {
      if (each.phase === 'greeted') each.push(message);
    }
  }
}

class Connection implements SimulatedConnection {
  readonly id: Id;
  readonly person: SimulatedPerson;
  isOpen = true;
  presence: Presence = { pointer: null, selection: [], writing: null, moving: null };
  /** `waiting`: asked to load the board again, gets nothing more until the next greeting. */
  phase: 'new' | 'greeted' | 'waiting' = 'new';
  /** Number of the last entry sent, `null` if the browser is not up to date. */
  sentSeq: Seq | null = null;
  readonly #instance: Instance;
  #toServer: string[] = [];
  #toBrowser: string[] = [];

  constructor(id: Id, person: SimulatedPerson, instance: Instance) {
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

function hasChangedAfter(object: BoardObject, seq: Seq): boolean {
  return [object.createdSeq, ...Object.values(object.changedSeqs)].some((each) => each > seq);
}

/** As if it had been stored and read again. */
function copyOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
