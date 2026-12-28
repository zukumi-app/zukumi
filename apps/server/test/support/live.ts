import {
  PROTOCOL_VERSION,
  idSchema,
  serverMessageSchema,
  type ClientMessage,
  type Id,
  type ServerMessage,
} from '@zukumi/model';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { Client } from './client.ts';

type MessageType = ServerMessage['type'];
export type MessageOf<T extends MessageType> = Extract<ServerMessage, { type: T }>;

const usualPatienceMs = 10_000;
const standSchema = z.object({ epoch: idSchema, seq: z.number() });

export interface OpenOptions {
  /** `null` sends no header. */
  readonly origin?: string | null;
  /** The name the browser believes to have reached. */
  readonly host?: string;
}

/** Live connection of one person. It remembers everything it has received. */
export class LiveConnection {
  readonly messages: ServerMessage[] = [];
  readonly closed: Promise<number>;
  private readonly watchers = new Set<() => void>();

  readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;

    this.closed = new Promise((resolve) => {
      socket.on('close', resolve);
    });
    socket.on('error', () => {
      // The close event follows and tells the test.
    });
    socket.on('message', (data: Buffer) => {
      this.messages.push(serverMessageSchema.parse(JSON.parse(data.toString())));
      for (const look of this.watchers) look();
    });
  }

  /** Opens the socket without saying hello. Fails with the status code if the server refuses. */
  static open(client: Client, board: string, options: OpenOptions = {}): Promise<LiveConnection> {
    const origin = options.origin === undefined ? new URL(client.url).origin : options.origin;
    const socket = new WebSocket(`${client.url.replace(/^http/, 'ws')}/api/boards/${board}/live`, {
      headers: {
        ...(client.cookie !== '' && { cookie: client.cookie }),
        ...(origin !== null && { origin }),
        ...(options.host !== undefined && { host: options.host }),
      },
    });
    const connection = new LiveConnection(socket);
    return new Promise((resolve, reject) => {
      socket.on('open', () => {
        resolve(connection);
      });
      socket.on('unexpected-response', (...[, response]) => {
        socket.terminate();
        const seconds = response.headers['retry-after'];
        const pause = seconds === undefined ? '' : ` for ${seconds} s`;
        reject(new Error(`Refused with ${String(response.statusCode)}${pause}`));
      });
    });
  }

  /** Opens the socket and says hello with the current stand of the board. */
  static async join(client: Client, board: Id): Promise<LiveConnection> {
    const connection = await LiveConnection.open(client, board);
    const { body } = await client.request('GET', `/api/boards/${board}/document`);
    const stand = standSchema.parse(body);
    connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand });
    await connection.next('catch_up');
    return connection;
  }

  onMessage(listener: () => void): void {
    this.watchers.add(listener);
  }

  send(message: ClientMessage): void {
    this.sendRaw(JSON.stringify(message));
  }

  sendRaw(text: string | Buffer): void {
    this.socket.send(text);
  }

  of<T extends MessageType>(type: T): MessageOf<T>[] {
    return this.messages.filter((message): message is MessageOf<T> => message.type === type);
  }

  /** The first message of a type that fits, also if it has arrived before. */
  next<T extends MessageType>(
    type: T,
    fits: (message: MessageOf<T>) => boolean = () => true,
    patienceMs = usualPatienceMs,
  ): Promise<MessageOf<T>> {
    const find = (): MessageOf<T> | undefined => this.of(type).find(fits);
    return this.until(`a message of the type ${type}`, find, patienceMs);
  }

  /** Waits until the received messages have a certain effect. */
  until<T>(
    description: string,
    look: () => T | undefined,
    patienceMs = usualPatienceMs,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.watchers.delete(watcher);
        reject(new Error(`Waited in vain for ${description}`));
      }, patienceMs);
      const watcher = (): void => {
        const found = look();
        if (found === undefined) return;
        clearTimeout(timer);
        this.watchers.delete(watcher);
        resolve(found);
      };
      this.watchers.add(watcher);
      watcher();
    });
  }
}
