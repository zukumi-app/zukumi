import { PROTOCOL_VERSION, type Id } from '@zukumi/model';
import { WebSocket, type RawData } from 'ws';
import type { Client } from '../../test/support/client.ts';
import type { Heard } from './traces.ts';

interface Request {
  /** Bytes are sent as they are, everything else as JSON. */
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Differ with every answer and are made by the server without looking at the content. */
const ignoredHeaders = new Set(['date', 'x-request-id', 'set-cookie', 'keep-alive', 'connection']);

const patienceMs = 10_000;

/** Somebody who reads along. Keeps everything as it came, because checking could drop the leak. */
export class Observer {
  readonly heard: Heard[] = [];
  private readonly sockets: WebSocket[] = [];
  private speaking: WebSocket | undefined;
  private lasting = 0;
  /** Of the workshop, by connection. */
  private readonly versions = new Map<WebSocket, number>();
  /** The round each connection has last heard a report about. */
  private readonly rounds = new Map<WebSocket, Id>();

  constructor(
    readonly name: string,
    readonly client: Client,
    readonly board: Id,
  ) {}

  /** The channel is the route as the server knows it, the path is the one that is asked for. */
  async ask(channel: string, path: string, { body, headers }: Request = {}): Promise<unknown> {
    const [method = 'GET'] = channel.split(' ');
    const response = await fetch(new URL(path, this.client.url), {
      method,
      headers: {
        origin: new URL(this.client.url).origin,
        cookie: this.client.cookie,
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && {
        body: body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body),
      }),
    });
    // A refusal because of too many requests would look like a server that keeps its secrets.
    if (response.status === 429) throw new Error(`${this.name} has asked too often`);
    const kept = [...response.headers].filter(([name]) => !ignoredHeaders.has(name));
    const text = await response.text();
    this.heard.push({
      at: Date.now(),
      channel,
      text: `${String(response.status)} ${JSON.stringify(kept)} ${text}`,
    });
    return response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined;
  }

  /** Opens a connection that listens until the end. Resolves once the server has answered. */
  async connect(
    stand: { epoch: Id; seq: number },
    until: readonly string[] = ['catch_up', 'reload'],
  ): Promise<WebSocket> {
    const { url, cookie } = this.client;
    const address = `${url.replace(/^http/, 'ws')}/api/boards/${this.board}/live`;
    const socket = new WebSocket(address, { headers: { cookie, origin: new URL(url).origin } });
    this.sockets.push(socket);
    const answered = new Promise<void>((resolve, reject) => {
      socket.on('message', (data: RawData) => {
        const text = asText(data);
        const { type, state, round } = JSON.parse(text) as {
          type: string;
          state?: { version: number };
          round?: Id;
        };
        if (type === 'workshop' && state) this.versions.set(socket, state.version);
        if (type === 'round_progress' && round) this.rounds.set(socket, round);
        if (type !== 'alive') this.heard.push({ at: Date.now(), channel: type, text });
        if (until.includes(type)) resolve();
      });
      socket.on('close', () => {
        reject(new Error(`${this.name} lost the connection before ${until.join(' or ')}`));
      });
    });
    await new Promise((resolve, reject) => {
      socket.on('open', resolve);
      socket.on('error', reject);
    });
    socket.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, stand }));
    await answered;
    return socket;
  }

  /** One connection for everything that is sent until the others are closed. */
  async speak(stand: { epoch: Id; seq: number }): Promise<WebSocket> {
    this.speaking ??= await this.connect(stand);
    return this.speaking;
  }

  /** Waits for a message of the type that is not among the first ones. */
  async hears(channel: string, after: number): Promise<void> {
    const endsAt = Date.now() + patienceMs;
    while (!this.heard.slice(after).some((each) => each.channel === channel)) {
      if (Date.now() > endsAt) throw new Error(`${this.name} has waited in vain for ${channel}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** All connections opened so far stay until the end. */
  keepConnections(): void {
    this.lasting = this.sockets.length;
  }

  /** Whether every connection that stays has heard of this version. */
  knowsWorkshop(version: number): boolean {
    return this.sockets
      .slice(0, this.lasting)
      .every((socket) => (this.versions.get(socket) ?? -1) >= version);
  }

  /** Whether every connection that stays has heard a report about this round. */
  knowsRound(round: Id): boolean {
    return this.sockets.slice(0, this.lasting).every((socket) => this.rounds.get(socket) === round);
  }

  /** The server accepts a limited number of connections. */
  closeOthers(): void {
    this.speaking = undefined;
    for (const socket of this.sockets.splice(this.lasting)) socket.terminate();
  }

  close(): void {
    for (const socket of this.sockets) socket.terminate();
  }
}

export function asText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString();
  return Buffer.isBuffer(data) ? data.toString() : Buffer.from(data).toString();
}
