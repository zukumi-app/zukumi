import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  clientMessageSchema,
  limits,
  PROTOCOL_VERSION,
  type ClientMessage,
  type Id,
  type Right,
} from '@zukumi/model';
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents, type BoardNumbers } from '../document/documents.ts';
import { Readiness } from '../health/readiness.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { parseJson } from '../json.ts';
import { describeError } from '../log.ts';
import { Metrics } from '../metrics/metrics.ts';
import { thoseFromTemplates } from '../object-info/record-marks.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Connection } from './connection.ts';
import type { CreateRoomExtension } from './room-extension.ts';
import { Room, type RoomContext } from './room.ts';
import { needsOf } from '../needs.ts';

const connectionsPerPerson = 10;
/** Without the bus, the database is the only way to learn about changes. */
const compareWithoutBusMs = 400;
/** With the bus, comparing only repairs lost hints. It has to happen within two seconds. */
const compareWithBusMs = 1_600;
const beatMs = 3_000;
const responseCheckMs = 15_000;
const drainMs = 3_000;
const longestReturnMs = 2_000;
const longestGoodbyeMs = 1_000;
const retryAfterFloodMs = 5_000;

const knownMessages: readonly string[] = clientMessageSchema.options.map(
  ({ shape }) => shape.type.value,
);
const unknownMessageSchema = z.object({
  type: z.string().refine((type) => !knownMessages.includes(type)),
});

/** What is known about a person before the connection opens. */
interface Arrival {
  readonly session: Session;
  readonly right: Right;
  readonly numbers: BoardNumbers;
  readonly reportedGuests: ReadonlySet<Id>;
  /** `false` if guests who arrive at other instances have taken the last places. */
  readonly hasPlace: boolean;
}

interface LiveBoardsNeeds {
  readonly database: Database;
  readonly bus: Bus;
  readonly documents: Documents;
  readonly sessions: Sessions;
  readonly readiness: Readiness;
  readonly metrics: Metrics;
  readonly access: BoardAccess;
  readonly presentPeople: PresentPeople;
  readonly clock: Clock;
}
export const liveBoardsNeeds = needsOf<LiveBoardsNeeds>('LiveBoards', {
  database: DATABASE,
  bus: Bus,
  documents: Documents,
  sessions: Sessions,
  readiness: Readiness,
  metrics: Metrics,
  access: BoardAccess,
  presentPeople: PresentPeople,
  clock: CLOCK,
});

/** All connections of this instance and the rooms they are in. */
@Injectable()
export class LiveBoards implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LiveBoards.name);
  private readonly rooms = new Map<Id, Room>();
  private readonly context: RoomContext;
  private readonly extensions: CreateRoomExtension[] = [];
  private timers: NodeJS.Timeout[] = [];
  private isEnding = false;
  /** What is still being compared. The rest does not wait for it. */
  private readonly comparing = new Set<object>();
  private comparedAt = 0;

  private readonly bus: Bus;
  private readonly documents: Documents;
  private readonly sessions: Sessions;
  private readonly readiness: Readiness;
  private readonly metrics: Metrics;

  constructor(
    @liveBoardsNeeds.injected
    needs: LiveBoardsNeeds,
  ) {
    const { database, bus, documents, sessions, readiness, metrics, access } = needs;
    const { presentPeople, clock } = needs;
    this.bus = bus;
    this.documents = documents;
    this.sessions = sessions;
    this.readiness = readiness;
    this.metrics = metrics;

    this.context = {
      instance: randomUUID(),
      access,
      bus,
      clock,
      documents,
      metrics,
      presentPeople,
      extensions: this.extensions,
      thoseFromTemplates: (board, objects) => thoseFromTemplates(database, board, objects),
      endInvalidSessions: (connections) => this.endInvalidSessions(connections),
      inBackground: (task) => {
        task().catch((error: unknown) => {
          this.logger.warn('background task failed', describeError(error));
        });
      },
    };
    metrics.addGauge('zukumi_connections', 'Open connections.', () => this.connections().length);
    metrics.addGauge('zukumi_bus_up', 'Whether the bus is available.', () => Number(bus.isUp));
  }

  /** Has to be called before the server listens. */
  extendWith(create: CreateRoomExtension): void {
    this.extensions.push(create);
  }

  onApplicationBootstrap(): void {
    this.bus.onSessionHint(({ account }) => {
      if (this.connectionsOf(account).length === 0) return;
      this.context.inBackground(() => this.endInvalidSessions());
    });
    this.timers = [
      setInterval(() => {
        this.compareWithDatabase();
      }, compareWithoutBusMs),
      setInterval(() => {
        for (const room of this.rooms.values()) room.beat();
      }, beatMs),
      setInterval(() => {
        for (const connection of this.connections()) connection.checkResponse();
      }, responseCheckMs),
    ];
  }

  /**
   * Leaves the load balancer time to notice, then writes what was received, says goodbye and stores
   * the boards. Without a signal nobody is waiting, for example in tests.
   */
  async beforeApplicationShutdown(signal?: string): Promise<void> {
    this.readiness.stop();
    if (signal !== undefined) await wait(drainMs);
    this.timers.forEach(clearInterval);
    this.isEnding = true;
    await this.documents.settled();
    const connections = this.connections();
    for (const connection of connections) {
      connection.end('shutting_down', Math.floor(Math.random() * longestReturnMs));
    }
    await Promise.race([
      Promise.all(connections.map(({ closed }) => closed)),
      wait(longestGoodbyeMs, undefined, { ref: false }),
    ]);
    await this.documents.finish();
  }

  /** Takes the guests other instances have reported, because this one knows only its own. */
  connect(
    board: Id,
    socket: WebSocket,
    { session, right, numbers, reportedGuests, hasPlace }: Arrival,
  ): void {
    const connection = new Connection(socket, session, right);
    socket.on('error', (error) => {
      this.logger.debug('connection failed', { requestId: connection.id, ...describeError(error) });
    });
    if (this.connectionsOf(connection.account).length >= connectionsPerPerson) {
      connection.end('too_many_connections', null);
      connection.release();
      return;
    }
    const isFull =
      session.role === 'link_guest' && this.isFull(board, session.person.id, reportedGuests);
    if (isFull || !hasPlace) {
      connection.end('board_full', null);
      connection.release();
      return;
    }

    const room = this.rooms.get(board) ?? new Room(board, this.context);
    this.rooms.set(board, room);
    room.add(connection, numbers);
    this.metrics.connectionsOpened.add();
    socket.on('message', (data, isBinary) => {
      this.receive(room, connection, bytesOf(data), isBinary);
    });
    socket.on('close', (code) => {
      room.remove(connection);
      connection.release();
      this.metrics.connectionsClosed.add({
        reason: connection.endedBecause ?? (isIntended(code) ? 'left' : 'lost'),
      });
      if (room.connections.size > 0) return;
      this.rooms.delete(board);
      this.context.inBackground(() => room.close());
    });
  }

  /** Whoever comes back or opens another tab has a place already. */
  private isFull(board: Id, guest: Id, reported: ReadonlySet<Id>): boolean {
    const here = [...(this.rooms.get(board)?.connections ?? [])]
      .filter(({ session, phase }) => session.role === 'link_guest' && phase !== 'ended')
      .map(({ account }) => account);
    const guests = new Set([...reported, ...here]);
    return !guests.has(guest) && guests.size >= limits.guestsPerBoard;
  }

  private receive(room: Room, connection: Connection, data: Buffer, isBinary: boolean): void {
    // Whatever arrives while ending is repeated by the browser on another instance.
    if (this.isEnding || connection.phase === 'ended') return;
    connection.received(data.length);
    if (!connection.budget.spend()) {
      connection.end('too_many_messages', retryAfterFloodMs);
      return;
    }
    const content = parseJson(isBinary ? '' : data.toString());
    const message = clientMessageSchema.safeParse(content);
    if (message.success) {
      this.handle(room, connection, message.data);
    } else if (unknownMessageSchema.safeParse(content).success) {
      this.metrics.ignoredMessages.add();
    } else {
      connection.end('invalid_message', null);
    }
  }

  private greet(
    room: Room,
    connection: Connection,
    { protocol, stand }: Extract<ClientMessage, { type: 'hello' }>,
  ): void {
    if (protocol === PROTOCOL_VERSION) {
      this.orDrop(connection, () => room.greet(connection, stand));
    } else {
      connection.end('protocol_unsupported', null);
    }
  }

  private handle(room: Room, connection: Connection, message: ClientMessage): void {
    const { phase } = connection;
    const extension = room.extensionFor(message.type);
    if (message.type === 'hello' && phase === 'waiting') {
      this.greet(room, connection, message);
    } else if (message.type === 'transactions' && phase === 'live') {
      this.orDrop(connection, () => room.submit(connection, message.transactions));
    } else if (message.type === 'presence' && phase !== 'waiting') {
      room.show(connection, message.presence);
    } else if (extension !== undefined && phase !== 'waiting') {
      // Catching up can take a moment. Until then nobody has seen what the message is about.
      if (phase === 'live') this.orDrop(connection, () => extension.receive(connection, message));
    } else {
      connection.end('invalid_message', null);
    }
  }

  /** After a failure nobody knows what was saved. Connecting again and repeating clears that up. */
  private orDrop(connection: Connection, task: () => Promise<void>): void {
    task().catch((error: unknown) => {
      this.logger.error('connection dropped', {
        requestId: connection.id,
        ...describeError(error),
      });
      connection.drop();
    });
  }

  private compareWithDatabase(): void {
    const now = performance.now();
    // The timer may fire a little early.
    const isDue = !this.bus.isUp || now - this.comparedAt > compareWithBusMs - 50;
    if (!isDue || this.rooms.size === 0) return;
    this.comparedAt = now;
    this.compareOnce(this.documents, () => this.compareBoards());
    this.compareOnce(this.sessions, () => this.endInvalidSessions());
  }

  /** Leaves it out while an earlier comparison of the same still runs. */
  private compareOnce(subject: object, compare: () => Promise<void>): void {
    if (this.comparing.has(subject)) return;
    this.comparing.add(subject);
    this.context.inBackground(async () => {
      try {
        await compare();
      } finally {
        this.comparing.delete(subject);
      }
    });
  }

  private async compareBoards(): Promise<void> {
    const rooms = new Map(this.rooms);
    const numbers = await this.documents.numbersOf([...rooms.keys()]);
    for (const [board, room] of rooms) {
      const current = numbers.get(board);
      if (current !== undefined) this.compareOnce(room, () => room.compare(current));
      else for (const connection of room.connections) connection.end('no_access', null);
    }
  }

  private async endInvalidSessions(
    connections: readonly Connection[] = this.connections(),
  ): Promise<void> {
    const hashes = new Map(
      connections.map(({ session }) => [session.hash.toString('hex'), session.hash]),
    );
    const valid = await this.sessions.stillValid([...hashes.values()]);
    const validHashes = new Set(valid.map((hash) => hash.toString('hex')));
    for (const connection of connections) {
      if (validHashes.has(connection.session.hash.toString('hex'))) continue;
      // Guests without an account cannot sign in again. Their access has ended.
      const isGuest = connection.session.role === 'link_guest';
      connection.end(isGuest ? 'no_access' : 'signed_out', null);
    }
  }

  private connections(): Connection[] {
    return [...this.rooms.values()].flatMap((room) => [...room.connections]);
  }

  private connectionsOf(account: Id): Connection[] {
    return this.connections().filter((connection) => connection.account === account);
  }
}

function bytesOf(data: RawData): Buffer {
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
}

function isIntended(code: number): boolean {
  return code === 1000 || code === 1001;
}
