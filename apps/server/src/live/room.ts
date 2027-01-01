import {
  can,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Entry,
  type Id,
  type Presence,
  type Seq,
  type ServerMessage,
  type Stand,
  type SentTransaction,
} from '@zukumi/model';
import type { BoardAccess } from '../access/board-access.ts';
import { earliest } from '../access/earliest.ts';
import type { Bus } from '../bus/bus.ts';
import type { BoardHint } from '../bus/hints.ts';
import type { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { BoardCopy } from '../document/board-copy.ts';
import type { BoardNumbers, Documents } from '../document/documents.ts';
import type { Metrics } from '../metrics/metrics.ts';
import { encode, type Connection } from './connection.ts';
import { NamelessNotes } from './nameless-notes.ts';
import type { CreateRoomExtension, RoomExtension } from './room-extension.ts';
import { RoomPresence, withoutEditing } from './room-presence.ts';

export interface RoomContext {
  readonly instance: Id;
  readonly access: BoardAccess;
  readonly bus: Bus;
  readonly clock: Clock;
  readonly documents: Documents;
  readonly metrics: Metrics;
  readonly presentPeople: PresentPeople;
  readonly extensions: readonly CreateRoomExtension[];
  /** Those of the objects that have come with a template. */
  thoseFromTemplates: (board: Id, objects: readonly Id[]) => Promise<ReadonlySet<Id>>;
  /** Ends those of them whose session is over. */
  endInvalidSessions: (connections: readonly Connection[]) => Promise<void>;
  /** Runs something nobody waits for. A failure is noted, the regular comparison repairs it. */
  inBackground: (task: () => Promise<void>) => void;
}

/** Everyone connected to one board on this instance. */
export class Room {
  readonly connections = new Set<Connection>();
  private followed: ReturnType<Documents['follow']> | undefined;
  /** Loaded before the first connection becomes live. */
  private copy: BoardCopy | undefined;
  private readonly presence: RoomPresence;
  private readonly nameless: NamelessNotes;
  private readonly extensions: readonly RoomExtension[];
  private readonly stopHints: () => void;
  private lastRightsCheck: Promise<void> = Promise.resolve();
  /** Numbers everybody here has been told about. `null` if unknown. */
  private accessVersion: number | null = null;
  /** When the next right here ends by itself. No version tells about that. */
  private nextExpiry: Date | null = null;
  private version: number | null = null;
  private settingsVersion: number | null = null;

  private readonly board: Id;
  private readonly context: RoomContext;

  constructor(board: Id, context: RoomContext) {
    this.board = board;
    this.context = context;

    const { bus, instance } = context;
    this.nameless = new NamelessNotes((notes) => context.thoseFromTemplates(board, notes));
    const outlets = {
      broadcast: (message: ServerMessage) => {
        this.broadcast(message);
      },
      publish: (hint: BoardHint) => {
        bus.tellBoard(board, hint);
      },
    };
    const presence = new RoomPresence(instance, {
      ...outlets,
      isKeptBack: (object) => this.isKeptBack(object),
    });
    this.presence = presence;
    this.extensions = context.extensions.map((create) =>
      create({
        ...outlets,
        board,
        connections: this.connections,
        everyone: () => presence.everyone(),
        setQuiet: (isQuiet) => {
          presence.setQuiet(isQuiet);
        },
        isQuiet: () => presence.isQuiet,
        changeHand: (connection, raisedAt) => {
          presence.changeHand(connection, raisedAt);
        },
      }),
    );
    this.stopHints = bus.onBoardHint(
      board,
      (hint) => {
        this.receiveHint(hint);
      },
      () => {
        // Asked any earlier, the answers could get lost.
        this.presence.askOthers();
      },
    );
  }

  /** Takes the numbers read before, because a change after the welcome has to stand out against them. */
  add(connection: Connection, { version, settingsVersion }: BoardNumbers): void {
    this.connections.add(connection);
    this.version ??= version;
    this.settingsVersion ??= settingsVersion;
    // The right may have changed since it was read.
    this.accessVersion = null;
  }

  remove(connection: Connection): void {
    this.connections.delete(connection);
    for (const extension of this.extensions) extension.left(connection);
    if (!this.presence.has(connection.id)) return;
    this.presence.leave(connection.id);
    this.reportPeople();
  }

  /** Has to be called when nobody is left. */
  async close(): Promise<void> {
    this.presence.close();
    for (const extension of this.extensions) extension.close();
    this.stopHints();
    const followed = await this.followed;
    followed?.leave();
  }

  /** Brings a connection up to date. From then on it gets every entry. */
  async greet(connection: Connection, stand: Stand): Promise<void> {
    connection.enter('greeting');
    if (!this.presence.has(connection.id)) {
      this.presence.join(connection.asPerson());
      this.reportPeople();
    }
    connection.send({
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      connection: connection.id,
      right: connection.right,
      serverTime: this.context.clock.now().toISOString(),
      people: this.presence.everyone(),
      knowsSeen: true,
    });
    const copy = await this.load();
    await this.nameless.learn(copy.known);
    // Browsers tell once where they are, and a room that is still quiet would forget it.
    for (const extension of this.extensions) await extension.ready?.();
    // Loading can take a while, and the right may have gone meanwhile.
    const right = await this.context.access.rightFor(this.board, connection.account);
    if (!can(right, 'view')) {
      await this.endAccess([connection]);
      return;
    }
    // Nothing may wait in here, otherwise entries could get lost.
    const isLive = await copy.read((contents) => {
      const answer = contents.catchUp(stand);
      connection.send(answer);
      connection.enter(answer.type === 'reload' ? 'waiting' : 'live');
      return answer.type !== 'reload';
    });
    if (!isLive) return;
    await Promise.all(this.extensions.map((extension) => extension.greeted(connection)));
  }

  /** The part of the board that answers messages of this type, if there is one. */
  extensionFor(type: ClientMessage['type']): RoomExtension | undefined {
    return this.extensions.find(({ accepts }) => accepts.includes(type));
  }

  /**
   * Keeps the order of the messages, because nothing waits before the submission. The right shown to
   * the browser decides whether it may try at all. The one under the lock decides about the change.
   */
  async submit(connection: Connection, transactions: readonly SentTransaction[]): Promise<void> {
    if (this.copy === undefined) throw new Error('Nobody can write before the board is loaded');
    const results = can(connection.right, 'edit_objects')
      ? await this.copy.submit(connection.account, transactions)
      : await this.copy.refuse(transactions);
    connection.send({ type: 'results', results: [...results] });
  }

  show({ id, right }: Connection, presence: Presence): void {
    if (!can(right, 'show_pointer')) return;
    this.presence.change(id, can(right, 'edit_objects') ? presence : withoutEditing(presence));
  }

  /** Has to be called regularly with the numbers from the database, because hints can get lost. */
  async compare(numbers: BoardNumbers): Promise<void> {
    const { seq, accessVersion, version, settingsVersion } = numbers;
    const isBoardNew = this.version !== null && version > this.version;
    const areSettingsNew = this.settingsVersion !== null && settingsVersion > this.settingsVersion;
    if (isBoardNew || areSettingsNew) this.broadcastChange();
    this.version = version;
    this.settingsVersion = settingsVersion;
    if (accessVersion !== this.accessVersion || this.hasExpired()) {
      await this.checkRights(accessVersion);
    }
    if (this.copy !== undefined) {
      if (seq > this.copy.seq) await this.copy.refresh();
      await this.nameless.learn(this.copy.known);
    }
    await Promise.all(this.extensions.map((extension) => extension.compare(numbers)));
  }

  beat(): void {
    this.presence.beat();
    this.reportPeople();
  }

  private isKeptBack(id: Id): boolean {
    if (this.copy === undefined) return false;
    const object = this.copy.known.get(id);
    return this.copy.isGone(id) || (object !== undefined && this.nameless.has(object));
  }

  /** Everybody here shares one attempt. After a failure the next one tries again. */
  private async load(): Promise<BoardCopy> {
    this.followed ??= this.context.documents.follow(this.board, (entries) => {
      this.distribute(entries);
    });
    try {
      const { copy } = await this.followed;
      this.copy = copy;
      // Others may have reported something before anybody here knew what has gone.
      this.presence.forgetGone();
      return copy;
    } catch (error) {
      this.followed = undefined;
      throw error;
    }
  }

  private receiveHint(hint: BoardHint): void {
    if (hint.type === 'entries') {
      this.context.inBackground(() => this.readSavedEntries(hint));
    } else if (hint.type === 'access') {
      this.context.inBackground(() => this.checkRights(null));
    } else if (hint.type === 'changed') {
      if (this.version !== null && hint.version <= this.version) return;
      this.version = hint.version;
      this.broadcastChange();
    } else {
      this.presence.receive(hint);
      for (const extension of this.extensions) extension.hint(hint);
    }
  }

  private async readSavedEntries({ seq, savedAt }: { seq: Seq; savedAt: number }): Promise<void> {
    if (this.copy === undefined || seq <= this.copy.seq) return;
    await this.copy.refresh();
    this.context.metrics.distribution.observe(Math.max(0, Date.now() - savedAt));
  }

  /** One after the other, so that an older answer never replaces a newer one. */
  private checkRights(accessVersion: number | null): Promise<void> {
    const check = this.lastRightsCheck.then(() => this.applyRights(accessVersion));
    this.lastRightsCheck = check.catch(() => undefined);
    return check;
  }

  /** The version has to be read before the rights. Then a change in between shows up next time. */
  private async applyRights(accessVersion: number | null): Promise<void> {
    const accounts = new Set([...this.connections].map(({ account }) => account));
    const rights = await this.context.access.rightsOf(this.board, [...accounts]);
    this.nextExpiry = earliest([...rights.values()].map(({ until }) => until));
    let isComplete = true;
    const shutOut: Connection[] = [];
    for (const connection of this.connections) {
      const right = rights.get(connection.account)?.right;
      if (right === undefined) {
        // Has arrived in the meantime.
        isComplete = false;
      } else if (!can(right, 'view')) {
        shutOut.push(connection);
      } else if (right !== connection.right) {
        connection.right = right;
        connection.send({ type: 'access', right });
        if (!can(right, 'edit_objects')) this.presence.stopEditing(connection.id);
        for (const extension of this.extensions) extension.rightChanged(connection);
      }
    }
    this.accessVersion = isComplete ? accessVersion : null;
    await this.endAccess(shutOut);
  }

  /** A blocked account loses its sessions together with its rights, and only the session is the reason. */
  private async endAccess(connections: readonly Connection[]): Promise<void> {
    if (connections.length === 0) return;
    try {
      await this.context.endInvalidSessions(connections);
    } finally {
      for (const connection of connections) connection.end('no_access', null);
    }
  }

  private hasExpired(): boolean {
    return this.nextExpiry !== null && this.nextExpiry <= this.context.clock.now();
  }

  private distribute(entries: readonly Entry[]): void {
    const message = encode({ type: 'entries', entries: [...entries] });
    for (const connection of this.connections) {
      if (connection.phase === 'live') connection.sendEncoded(message);
    }
    if (entries.some(({ operations }) => operations.some(({ op }) => op === 'delete'))) {
      this.presence.forgetGone();
    }
  }

  private broadcastChange(): void {
    this.broadcast({ type: 'changed', area: 'board' });
  }

  private broadcast(message: ServerMessage): void {
    const encoded = encode(message);
    for (const connection of this.connections) {
      if (connection.phase !== 'waiting') connection.sendEncoded(encoded);
    }
  }

  private reportPeople(): void {
    const { instance, presentPeople } = this.context;
    const people = this.presence.own().map(({ account, name, color, label, picture }) => ({
      ...{ id: account, name, color, label },
      ...(picture !== undefined && { picture }),
    }));
    presentPeople.report(this.board, instance, people);
  }
}
