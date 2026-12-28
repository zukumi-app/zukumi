import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Operation } from '@zukumi/model';
import {
  problemSchema,
  restOf,
  workshopStateSchema,
  type AgendaStep,
  type WorkshopState,
} from '@zukumi/model/service';
import { Documents } from '../../src/document/documents.ts';
import { transaction } from './changes.ts';
import type { Answer, Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { accountOf, startServer, type TestServer } from './server.ts';

export const minute = 60_000;

export let server: TestServer;

/** Owns the boards. */
export let aylin: Client;

export let jonas: Client;

export let mira: Client;

/** Has the role of a guest. */
export let lotte: Client;

export let emil: Client;

/** Two people and a guest may edit, one may only view. */
export async function openBoard(): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'edit');
  await aylin.share(board, accountOf('lotte'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  return board;
}

interface SentWith {
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** The request is a method, followed by the path within the workshop if there is one. */
export function sendWith(
  client: Client,
  board: Id,
  request: string,
  { body, headers = {} }: SentWith,
): Promise<Answer> {
  const [method = '', path = ''] = request.split(' ');
  return client.request(method, `/api/boards/${board}/workshop${path}`, {
    headers,
    ...(body !== undefined && { body }),
  });
}

export function send(client: Client, board: Id, request: string, body?: unknown): Promise<Answer> {
  return sendWith(client, board, request, { body });
}

export function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

export function startTimer(client: Client, board: Id, durationMs = 5 * minute): Promise<Answer> {
  return send(client, board, 'PUT /timer', { durationMs });
}

export function restIn({ timer, serverTime }: WorkshopState): number | null {
  if (timer === null) throw new Error('There is no timer');
  return restOf(timer, Date.parse(serverTime));
}

export function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

export function step(changes: Partial<AgendaStep> = {}): AgendaStep {
  return {
    id: randomUUID(),
    brief: 'Collect ideas',
    frame: null,
    durationMs: 3 * minute,
    tools: null,
    activity: { type: 'open' },
    ...changes,
  };
}

export async function prepareAgenda(board: Id, steps: readonly AgendaStep[]): Promise<Answer> {
  const { version } = await stateFor(aylin, board);
  return sendWith(aylin, board, 'PUT /agenda', {
    body: { steps },
    headers: { 'if-match': `"${String(version)}"` },
  });
}

/** Creates frames in the given order of the list, which is not the one of their creation. */
export async function addFrames(board: Id): Promise<{ first: Id; second: Id }> {
  const [first, second] = [randomUUID(), randomUUID()];
  const frame = (object: Id, position: string): Operation => ({
    op: 'create',
    object,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000', position },
  });
  const connection = await LiveConnection.join(aylin, board);
  connection.send({
    type: 'transactions',
    transactions: [transaction(frame(second, 'X00000'), frame(first, 'V00000'))],
  });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The frames were refused');
  return { first, second };
}

export const hidden = {
  type: 'hidden',
  settings: {
    area: { type: 'view', rect: { x: 0, y: 0, width: 800, height: 600 } },
    names: 'shown',
    others: 'sheets',
    look: null,
  },
} as const satisfies AgendaStep['activity'];

// Notes for presenting

export async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const [result] = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (result?.status !== 'accepted') throw new Error('The board could not be prepared');
}

export async function createFrame(board: Id): Promise<Id> {
  const object = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  await change(board, { op: 'create', object, kind: 'frame', props });
  return object;
}

// Rights

export const requests = {
  state: ['GET', '', undefined, 200],
  brief: ['PATCH', '', { brief: 'Go' }, 403],
  timer: ['PUT', '/timer', { durationMs: minute }, 403],
  'remove timer': ['DELETE', '/timer', undefined, 403],
  time: ['POST', '/time', { change: 'pause' }, 403],
  agenda: ['PUT', '/agenda', { steps: [] }, 403],
  'next step': ['POST', '/agenda/next', { from: null }, 403],
  moderator: ['PUT', '/moderator', { person: accountOf('emil') }, 403],
  facilitators: ['PUT', '/facilitators', { mode: 'editors', named: [] }, 403],
  finish: ['POST', '/finish', undefined, 403],
  'read a note': ['GET', `/presenter-notes/${randomUUID()}`, undefined, 200],
  'write a note': ['PUT', `/presenter-notes/${randomUUID()}`, { text: 'Mine' }, 403],
} as const;

export async function setUp(): Promise<void> {
  server = await startServer();
  [aylin, jonas, mira, lotte, emil] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('mira'),
    server.signIn('lotte'),
    server.signIn('emil'),
  ]);
}

export async function tearDown(): Promise<void> {
  await server.close();
}
