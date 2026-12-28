import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  emptyTextField,
  kinds,
  withheldListSchema,
  type BoardDocument,
  type BoardObject,
  type FrameProps,
  type Id,
  type Operation,
  type TransactionResult,
  type WithheldList,
  without,
} from '@zukumi/model';
import {
  ownVotesSchema,
  problemSchema,
  workshopStateSchema,
  type OwnVotes,
} from '@zukumi/model/service';
import { textUpdateFrom } from '@zukumi/model/text';
import { newNote, newText, richText, transaction } from './changes.ts';
import { idIn, type Answer, type Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { pictures } from './pictures.ts';
import { accountOf, startServer, type TestServer } from './server.ts';

export const area = { x: 0, y: 0, width: 800, height: 600 };

export const secret = 'Quorvex blimsaat';

export let first: TestServer;

let second: TestServer;

/** Owns the boards. */
export let aylin: Client;

/** Moderates and hides, on the second instance. */
export let jonas: Client;

/** May edit as well. */
export let mira: Client;

/** May only view, on the second instance. */
export let emil: Client;

export let opened: LiveConnection[] = [];

export async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

export async function change(
  client: Client,
  board: Id,
  ...operations: Operation[]
): Promise<TransactionResult | undefined> {
  const connection = await join(client, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  return results[0];
}

export function newFrame(object: Id): Operation {
  const defaults = without(kinds.frame.defaults(), 'isVeiled');
  return {
    op: 'create',
    object,
    kind: 'frame',
    props: { ...defaults, ...area, order: 'V00000' },
  };
}

interface Hidden {
  readonly board: Id;
  readonly frame: Id;
}

/** A frame with a title and two notes, one of them with the secret. */
export async function boardWithFrame(): Promise<
  Hidden & { readonly note: Id; readonly other: Id }
> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  const [frame, note, other] = [randomUUID(), randomUUID(), randomUUID()];
  await change(
    aylin,
    board,
    newFrame(frame),
    newText(frame, 'Solution'),
    newNote(note, { x: 100, y: 100, parent: frame }),
    newText(note, secret),
    newNote(other, { x: 400, y: 100, parent: frame }),
  );
  return { board, frame, note, other };
}

export function hide(client: Client, board: Id, frame: Id): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/frames/${frame}/hide`);
}

export function show(client: Client, board: Id, frame: Id): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/frames/${frame}/show`);
}

export function documentFor(client: Client, board: Id): Promise<BoardDocument> {
  return client.get(`/api/boards/${board}/document`, boardDocumentSchema);
}

export function listFor(client: Client, board: Id): Promise<WithheldList> {
  return client.get(`/api/boards/${board}/withheld`, withheldListSchema);
}

export async function withheldFor(client: Client, board: Id): Promise<WithheldList['parts']> {
  const { parts } = await listFor(client, board);
  return parts;
}

/** Until everybody may see what has just been shown. */
export function waitUntilShown(): void {
  for (const server of [first, second]) server.advanceTime(2_000);
}

export async function addPicture(board: Id): Promise<Id> {
  const picture = randomUUID();
  await fetch(new URL(`/api/boards/${board}/media/${picture}`, aylin.url), {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: aylin.url, 'content-type': 'image/png' },
    body: new Uint8Array(pictures.png),
  });
  return picture;
}

export function newImage(media: Id, parent: Id | null): Operation {
  const place = { x: 10, y: 10, order: 'V00001', parent };
  const props = { ...kinds.image.defaults(), ...place, media };
  return { op: 'create', object: randomUUID(), kind: 'image', props };
}

export async function statusOfPicture(client: Client, board: Id, picture: Id): Promise<number> {
  const { status } = await fetch(new URL(`/api/boards/${board}/media/${picture}`, client.url), {
    headers: { cookie: client.cookie },
  });
  return status;
}

export function startVote(board: Id, frame: Id | null): Promise<Answer> {
  const rules = { question: 'Which first?', perPerson: 1, perObject: 1, guestsMayVote: true };
  const body = { ...rules, frame, durationMs: null, endsAt: null };
  return jonas.request('POST', `/api/boards/${board}/votes`, { body });
}

export function startRound(board: Id, frame: Id): Promise<Answer> {
  const settings = { durationMs: null, names: 'shown', others: 'sheets', look: null };
  const body = { ...settings, area: { type: 'frame', frame }, center: { x: 0, y: 0 } };
  return jonas.request('POST', `/api/boards/${board}/rounds`, { body });
}

export function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

/** What makes up an object for people, without the numbers of its changes. */
export async function contentsFor(
  client: Client,
  board: Id,
): Promise<ReadonlyMap<Id, Pick<BoardObject, 'props' | 'texts'>>> {
  const { objects } = await documentFor(client, board);
  return new Map(objects.map(({ id, props, texts }) => [id, { props, texts }]));
}

export async function openVoteWith(
  board: Id,
  ...choices: readonly (readonly [Client, Id])[]
): Promise<Id> {
  const id = idIn(await startVote(board, null));
  for (const [client, object] of choices) {
    const path = `/api/boards/${board}/votes/${id}/choices/${object}`;
    const { status } = await client.request('PUT', path, { body: { votes: 1 } });
    if (status !== 200) throw new Error('The vote was not counted');
  }
  return id;
}

export function ownVotes(client: Client, board: Id, vote: Id): Promise<OwnVotes> {
  return client.get(`/api/boards/${board}/votes/${vote}/own`, ownVotesSchema);
}

export async function closeVote(board: Id, vote: Id): Promise<unknown> {
  await jonas.request('POST', `/api/boards/${board}/votes/${vote}/close`);
  const { vote: closed } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  return closed?.result;
}

/** A hidden frame with a table that has lost a row with the secret before. */
export async function boardWithRemovedRow(): Promise<
  Hidden & { readonly table: Id; readonly cell: string; readonly returnRow: Operation }
> {
  const { board, frame } = await boardWithFrame();
  const [table, row, column] = [randomUUID(), randomUUID(), randomUUID()];
  const [cell, height] = [`cell/${row}/${column}`, { rank: 'V00000', height: 48 }];
  const props = {
    ...{ ...kinds.table.defaults(), x: 10, y: 300, order: 'V00001', parent: frame },
    ...{ [`columns/${column}`]: { rank: 'V00000', width: 160 }, [`rows/${row}`]: height },
  };
  const empty = emptyTextField(table);
  const typed: Operation = {
    op: 'text',
    object: table,
    field: cell,
    generation: empty.generation,
    update: textUpdateFrom(richText('Zwirbelkranz im Moos'), empty),
  };
  await change(aylin, board, { op: 'create', object: table, kind: 'table', props }, typed);
  await change(aylin, board, { op: 'set', object: table, props: { [`rows/${row}`]: null } });
  await hide(jonas, board, frame);
  const returnRow: Operation = { op: 'set', object: table, props: { [`rows/${row}`]: height } };
  return { board, frame, table, cell, returnRow };
}

type Place = Pick<FrameProps, 'x' | 'y' | 'order' | 'parent'>;

export function newHolder(kind: 'frame' | 'lanes', object: Id, place: Place): Operation {
  if (kind === 'lanes') {
    return { op: 'create', object, kind, props: { ...kinds.lanes.defaults(), ...place } };
  }
  const defaults = without(kinds.frame.defaults(), 'isVeiled');
  return { op: 'create', object, kind, props: { ...defaults, ...place } };
}

/** Jonas has hidden a frame, and then Mira the one around it. */
export async function boardWithNestedFrames(): Promise<
  Readonly<Record<'board' | 'inner' | 'outer' | 'note', Id>>
> {
  const { board, frame: inner, note } = await boardWithFrame();
  const outer = randomUUID();
  await change(aylin, board, newFrame(outer), {
    op: 'set',
    object: inner,
    props: { parent: outer },
  });
  await hide(jonas, board, inner);
  await hide(mira, board, outer);
  return { board, inner, outer, note };
}

export function protect(board: Id, object: Id): Promise<TransactionResult | undefined> {
  return change(aylin, board, { op: 'set', object, props: { protected: true } });
}

export async function setUp(): Promise<void> {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas, mira, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    first.signIn('mira'),
    second.signIn('emil'),
  ]);
}

export function prepare(): void {
  // Requests are limited by the minute.
  for (const server of [first, second]) server.advanceTime(60_000);
}

export async function reset(): Promise<void> {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
}

export async function tearDown(): Promise<void> {
  await Promise.all([first.close(), second.close()]);
}
