import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  idSchema,
  PROTOCOL_VERSION,
  type Id,
  type Operation,
  type Point,
  type Presence,
  type RichText,
} from '@zukumi/model';
import { WebSocket, type RawData } from 'ws';
import { z } from 'zod';
import { transaction } from '../../test/support/changes.ts';
import type { Client } from '../../test/support/client.ts';
import { asText } from './observer.ts';
import { HiddenNote } from './hidden-note.ts';

const messageSchema = z.object({ type: z.string() });
const resultSchema = z.object({ id: idSchema, version: z.number(), status: z.string() });
const hiddenResultsSchema = z.object({ results: z.array(resultSchema) });
const resultsSchema = z.object({
  results: z.array(z.object({ transaction: idSchema, status: z.string() })),
});
type Result = z.infer<typeof resultSchema>;

const patienceMs = 10_000;

function typeOf(message: unknown): string {
  return messageSchema.parse(message).type;
}

/** Writes hidden notes and waits for every answer. */
export class Writer {
  private versions = 0;
  private readonly answers = new Map<string, (result: Result) => void>();

  private readonly socket: WebSocket;
  private readonly round: Id;

  private constructor(socket: WebSocket, round: Id) {
    this.socket = socket;
    this.round = round;

    socket.on('message', (data: RawData) => {
      const message: unknown = JSON.parse(asText(data));
      if (typeOf(message) !== 'hidden_results') return;
      for (const result of hiddenResultsSchema.parse(message).results) {
        this.answers.get(`${result.id}/${String(result.version)}`)?.(result);
      }
    });
  }

  static async join(client: Client, board: Id, round: Id): Promise<Writer> {
    const { epoch, seq } = await client.get(`/api/boards/${board}/document`, boardDocumentSchema);
    const { url, cookie } = client;
    const address = `${url.replace(/^http/, 'ws')}/api/boards/${board}/live`;
    const socket = new WebSocket(address, { headers: { cookie, origin: new URL(url).origin } });
    await new Promise((resolve, reject) => {
      socket.on('open', resolve);
      socket.on('error', reject);
    });
    const greeted = new Promise<void>((resolve) => {
      socket.on('message', (data: RawData) => {
        if (typeOf(JSON.parse(asText(data))) === 'catch_up') resolve();
      });
    });
    const hello = { type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq } };
    socket.send(JSON.stringify(hello));
    await greeted;
    return new Writer(socket, round);
  }

  /** Changes the board for everybody. Fails if the server refuses, because then nothing would be tested. */
  async change(operation: Operation): Promise<void> {
    const change = transaction(operation);
    const status = new Promise<string | undefined>((resolve, reject) => {
      const giveUp = setTimeout(() => {
        reject(new Error('The change was not answered in time'));
      }, patienceMs).unref();
      this.socket.on('message', (data: RawData) => {
        const message: unknown = JSON.parse(asText(data));
        if (typeOf(message) !== 'results') return;
        const { results } = resultsSchema.parse(message);
        const result = results.find((each) => each.transaction === change.id);
        if (result === undefined) return;
        clearTimeout(giveUp);
        resolve(result.status);
      });
    });
    this.socket.send(JSON.stringify({ type: 'transactions', transactions: [change] }));
    if ((await status) !== 'accepted') throw new Error('The change was refused');
  }

  newNote(place: Point): HiddenNote {
    return new HiddenNote(this, randomUUID(), place);
  }

  /** Fails if the server does not save the note, because then nothing would be tested. */
  async send(id: Id, place: Point, content: RichText | null): Promise<void> {
    this.versions += 1;
    const version = this.versions;
    const answer = new Promise<Result>((resolve, reject) => {
      const giveUp = (reason: string) => (): void => {
        reject(new Error(`The hidden note was not answered: ${reason}`));
      };
      this.answers.set(`${id}/${String(version)}`, resolve);
      this.socket.once('close', giveUp('the connection has ended'));
      setTimeout(giveUp('no answer in time'), patienceMs).unref();
    });
    const look = { format: 'normal', scale: 1, color: 'straw' };
    const note = { round: this.round, id, version, place, look, content };
    this.socket.send(JSON.stringify({ type: 'hidden_note', note }));
    const { status } = await answer;
    if (status !== 'saved') throw new Error(`The hidden note was not saved: ${status}`);
  }

  /** As a browser does when somebody clicks on an object. */
  select(object: Id): void {
    this.act({ x: 1, y: 1 }, object);
  }

  /** Points there, sees that part of the board, selects the object and writes in it. */
  act(at: Point, object: Id, more: Partial<Presence> = {}): void {
    const view = { center: at, zoom: 1 };
    const presence = {
      pointer: at,
      view,
      selection: [object],
      writing: object,
      moving: null,
      ...more,
    };
    this.socket.send(JSON.stringify({ type: 'presence', presence }));
  }

  close(): void {
    this.socket.terminate();
  }
}
