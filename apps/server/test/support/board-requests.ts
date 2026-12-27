import { randomUUID } from 'node:crypto';
import {
  boardVersionSchema,
  createdLinkSchema,
  emptyTextField,
  idSchema,
  kinds,
  meSchema,
  orderBetween,
  voteInfoSchema,
  type Id,
  type NewObject,
  type Operation,
} from '@zukumi/model';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { Documents } from '../../src/document/documents.ts';
import { newNote, transaction } from './changes.ts';
import type { Client } from './client.ts';
import type { Demand } from './club.ts';
import { dayMs, joinedGuest } from './guests.ts';
import { pictures } from './pictures.ts';
import { startRound, wholeView } from './rounds.ts';
import { accountOf, type TestServer } from './server.ts';
import { firstComment, saying, startThread } from './talk.ts';

const minute = 60_000;

/** Where a request takes place. The owner of the team has made the board. */
export interface Place {
  readonly server: TestServer;
  readonly owner: Client;
  readonly board: Id;
  readonly project: Id;
  readonly team: Id;
  /** Whoever sends the request later. May comment while the board is prepared. */
  readonly asker: Client;
}

export type Parts = Readonly<Record<string, string>>;

export interface BoardRequest extends Demand {
  /** What is asked for, if the route alone does not tell. */
  readonly what?: string;
  /** What somebody wants to do. Each needs a right of its own. */
  readonly row: 'see' | 'copy' | 'take part' | 'change' | 'history' | 'moderate' | 'administer';
  readonly status: number;
  /** Open to the administration although it needs more than the right to edit. */
  readonly forVisit?: true;
  /** Open to the administration even before it gives a reason. */
  readonly beforeReason?: true;
  readonly body?: (place: Place) => unknown;
  readonly headers?: () => Record<string, string>;
  /** Makes sure that there is something to ask for. Returns the parts of the path. */
  readonly prepare?: (place: Place) => Promise<Parts>;
  /** Refused as if there was nothing, because anything else would tell that something is hidden. */
  readonly isKeptQuiet?: true;
  /** Only makes sense once the board is in the trash. */
  readonly inTrash?: true;
}

export type BoardRoute =
  `${'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} /api/boards/:board${string}`;

async function made(owner: Client, method: string, path: string, body?: unknown): Promise<unknown> {
  const answer = await owner.request(method, path, { ...(body !== undefined && { body }) });
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${String(answer.status)}`);
  return answer.body;
}

/** What it takes to put something on a board. */
type Spot = Pick<Place, 'server' | 'board'>;

async function change({ server, board }: Spot, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const [result] = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (result?.status !== 'accepted') throw new Error('The board could not be prepared');
}

export async function note(place: Place): Promise<{ object: Id }> {
  const object = randomUUID();
  await change(place, newNote(object));
  return { object };
}

/** On a board that keeps who has created and changed something. */
async function recordedNote(place: Place): Promise<Parts> {
  const { status } = await place.owner.request('PATCH', `/api/boards/${place.board}`, {
    headers: { 'if-match': '"1"' },
    body: { recordsChanges: true },
  });
  if (status !== 200) throw new Error('The setting was refused');
  return note(place);
}

export async function frame(place: Spot): Promise<{ frame: Id }> {
  const id = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  await change(place, { op: 'create', object: id, kind: 'frame', props });
  return { frame: id };
}

/** By the owner, so that nobody else may show it without full access. */
async function hiddenFrame(place: Place): Promise<Parts> {
  const parts = await frame(place);
  await made(place.owner, 'POST', `/api/boards/${place.board}/frames/${parts.frame}/hide`);
  return parts;
}

async function hiddenNote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  await made(place.owner, 'POST', `/api/boards/${place.board}/objects/${object}/hide`);
  return { object };
}

const anywhere = () => Promise.resolve({ frame: randomUUID() });

async function thread(place: Place, author: Client): Promise<{ thread: Id; comment: Id }> {
  const started = await startThread(author, place.board, saying('Agreed'));
  return { thread: started.id, comment: firstComment(started) };
}
const ownThread = (place: Place) => thread(place, place.asker);
const foreignThread = (place: Place) => thread(place, place.owner);

async function deletedComment(place: Place): Promise<Parts> {
  const own = await ownThread(place);
  const path = `/api/boards/${place.board}/comments/${own.thread}/${own.comment}`;
  await made(place.asker, 'DELETE', path);
  return own;
}

async function deletedNote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  await change(place, { op: 'delete', object });
  return {};
}

async function version({ owner, board }: Place): Promise<{ version: Id }> {
  const body = await made(owner, 'POST', `/api/boards/${board}/versions`, { name: 'Before' });
  return { version: boardVersionSchema.parse(body).id };
}

/** For the organization, so that everybody but guests can use it. */
async function templateForAll({ server }: Place): Promise<{ template: Id }> {
  const template = randomUUID();
  const id = randomUUID();
  const props = { ...kinds.note.defaults(), x: 0, y: 0, order: orderBetween(null, null) };
  const objects = JSON.stringify([
    { id, kind: 'note', props, texts: { text: emptyTextField(id) } },
  ] satisfies NewObject[]);
  await sql`
    insert into template
      (id, organization_id, created_by, created_at, name, objects, preview, steps)
    select ${template}::uuid, organization_id, id, now(), 'For all', ${objects}::jsonb, ${objects}::jsonb,
      '[]'
    from account where id = ${accountOf('mira')}
  `.execute(server.database);
  return { template };
}

const newLink = () => ({
  right: 'view',
  expiresAt: new Date(Date.now() + 60 * dayMs).toISOString(),
});

async function link({ owner, board }: Place): Promise<{ link: Id; token: string }> {
  const body = await made(owner, 'POST', `/api/boards/${board}/links`, newLink());
  const created = createdLinkSchema.parse(body);
  return { link: created.link.id, token: created.token };
}

async function guest(place: Place): Promise<Parts> {
  const visitor = await joinedGuest(place.server.url, (await link(place)).token);
  return { guest: (await visitor.get('/api/me', meSchema)).person.id };
}

async function picture({ owner, board }: Place): Promise<Parts> {
  const id = randomUUID();
  const { status } = await sendPicture(owner, `/api/boards/${board}/media/${id}`);
  if (status !== 201) throw new Error('The picture was refused');
  return { picture: id };
}

async function entryOfLotte({ owner, board }: Place): Promise<Parts> {
  await owner.share(board, accountOf('lotte'), 'view');
  return { account: accountOf('lotte') };
}

async function report(place: Place): Promise<Parts> {
  const path = `/api/boards/${place.board}/reports`;
  await made(place.owner, 'POST', path, await note(place));
  // Shown after a while, so that nobody can tell who was there.
  place.server.advanceTime(6 * minute);
  const { reports } = (await made(place.owner, 'GET', path)) as { reports: { id: Id }[] };
  return { report: idSchema.parse(reports[0]?.id) };
}

async function clearedReactions(place: Place): Promise<Parts> {
  const { object } = await note(place);
  const path = `/api/boards/${place.board}/reactions/clear`;
  const body = (await made(place.owner, 'POST', path, { objects: [object] })) as { id: Id };
  return { step: body.id };
}

const rules = {
  ...{ question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true },
  ...{ frame: null, durationMs: null, endsAt: null },
};

async function vote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  const body = await made(place.owner, 'POST', `/api/boards/${place.board}/votes`, rules);
  return { vote: voteInfoSchema.parse(body).id, object };
}

export async function round({ server, owner, board }: Place): Promise<{ round: Id }> {
  const { id } = await startRound(owner, board);
  // It is announced for some seconds.
  server.advanceTime(minute);
  return { round: id };
}

async function shownRound(place: Place): Promise<Parts> {
  const running = await round(place);
  await made(place.owner, 'POST', `/api/boards/${place.board}/rounds/${running.round}/reveal`);
  place.server.advanceTime(minute);
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`
        select from round where id = ${running.round} and shown_at is not null
      `.execute(place.server.database);
      return rows.length === 1;
    },
    { timeout: 10_000 },
  );
  return running;
}

async function timer({ owner, board }: Place): Promise<Parts> {
  await made(owner, 'PUT', `/api/boards/${board}/workshop/timer`, { durationMs: 60 * minute });
  return {};
}

async function agenda({ owner, board }: Place): Promise<Parts> {
  const step = {
    ...{ id: randomUUID(), brief: '', frame: null, durationMs: null, tools: null },
    activity: { type: 'open' },
  };
  const { status } = await owner.request('PUT', `/api/boards/${board}/workshop/agenda`, {
    headers: { 'if-match': '"0"' },
    body: { steps: [step] },
  });
  if (status !== 200) throw new Error('The agenda was refused');
  return {};
}

const always = (value: unknown) => () => value;
const firstVersion = () => ({ 'if-match': '"1"' });
const newKey = () => ({ 'idempotency-key': randomUUID() });

const see = { row: 'see', needs: 'view', status: 200 } as const;
const takePart = { row: 'take part', needs: 'comment', status: 200 } as const;
const edit = { row: 'change', needs: 'edit', status: 200 } as const;
const lookBack = { row: 'history', needs: 'edit', status: 200 } as const;
/** A version names its maker for good, and nothing may remain of the administration. */
const keepVersion = { ...lookBack, notFor: ['visit'] } as const satisfies Partial<BoardRequest>;
/** Guests only if somebody has named them. */
const moderate = {
  ...{ row: 'moderate', needs: 'edit', status: 200 },
  notFor: ['guest', 'visit'],
} as const satisfies Partial<BoardRequest>;
const administer = { row: 'administer', needs: 'full', status: 200 } as const;
const inTeam = ({ team, project }: Place) => ({ type: 'team', team, project });

/** Every route of a board with a request that works for whoever may send it. */
export const boardRequests: Readonly<Record<BoardRoute, BoardRequest | readonly BoardRequest[]>> = {
  'GET /api/boards/:board': { ...see, beforeReason: true },
  'GET /api/boards/:board/people': see,
  'GET /api/boards/:board/document': see,
  'GET /api/boards/:board/preview': see,
  'GET /api/boards/:board/dates': { ...see, notFor: ['guest'] },
  'GET /api/boards/:board/events': { ...see, notFor: ['guest'] },
  'PUT /api/boards/:board/visit': {
    ...see,
    status: 204,
    body: always({ view: { center: { x: 0, y: 0 }, zoom: 1 } }),
  },
  'PUT /api/boards/:board/favorite': { ...see, status: 204, notFor: ['visit'] },
  'DELETE /api/boards/:board/favorite': { ...see, status: 204 },
  'GET /api/boards/:board/media/:picture': { ...see, prepare: picture },
  'GET /api/boards/:board/comments': see,
  'PUT /api/boards/:board/comments/:thread/read': {
    ...see,
    status: 204,
    prepare: foreignThread,
    body: always({ until: new Date().toISOString() }),
  },
  'GET /api/boards/:board/objects/:object/info': {
    ...see,
    notFor: ['guest', 'visit'],
    prepare: recordedNote,
  },
  'GET /api/boards/:board/reactions': see,
  'GET /api/boards/:board/reactions/:object': { ...see, prepare: note },
  'POST /api/boards/:board/reports': { ...see, status: 204, prepare: note },
  'GET /api/boards/:board/votes': see,
  'GET /api/boards/:board/withheld': see,
  'GET /api/boards/:board/workshop': see,
  'GET /api/boards/:board/workshop/presenter-notes/:frame': { ...see, prepare: anywhere },

  'POST /api/boards/:board/copies': {
    ...{ row: 'copy', needs: 'view', status: 201, notFor: ['guest', 'visit'] },
    headers: newKey,
    body: always({ name: 'Copy', withVoteResults: false }),
  },

  'GET /api/boards/:board/comments/people': takePart,
  'POST /api/boards/:board/comments': {
    ...takePart,
    status: 201,
    body: () => ({
      ...{ id: randomUUID(), comment: randomUUID(), body: saying('Agreed') },
      anchor: { type: 'point', at: { x: 0, y: 0 } },
    }),
  },
  'POST /api/boards/:board/comments/:thread': {
    ...takePart,
    status: 201,
    prepare: foreignThread,
    body: () => ({ id: randomUUID(), body: saying('Agreed') }),
  },
  'PUT /api/boards/:board/comments/:thread/resolved': {
    ...takePart,
    prepare: foreignThread,
    body: always({ isResolved: true }),
  },
  'PATCH /api/boards/:board/comments/:thread/:comment': {
    ...takePart,
    prepare: ownThread,
    body: always({ body: saying('Not agreed') }),
  },
  'DELETE /api/boards/:board/comments/:thread/:comment': [
    { ...takePart, what: 'an own comment', status: 204, prepare: ownThread },
    { ...administer, what: 'the comment of somebody else', status: 204, prepare: foreignThread },
  ],
  'POST /api/boards/:board/comments/:thread/:comment/restore': {
    ...takePart,
    prepare: deletedComment,
  },
  'PUT /api/boards/:board/reactions/:object': {
    ...takePart,
    prepare: note,
    body: always({ emoji: 'heart' }),
  },
  'DELETE /api/boards/:board/reactions/:object': { ...takePart, prepare: note },
  'GET /api/boards/:board/votes/:vote/own': { ...takePart, notFor: ['visit'], prepare: vote },
  'PUT /api/boards/:board/votes/:vote/choices/:object': {
    ...takePart,
    notFor: ['visit'],
    prepare: vote,
    body: always({ votes: 1 }),
  },
  'PUT /api/boards/:board/votes/:vote/done': { ...takePart, notFor: ['visit'], prepare: vote },
  'DELETE /api/boards/:board/votes/:vote/done': { ...takePart, notFor: ['visit'], prepare: vote },

  'PATCH /api/boards/:board': [
    {
      ...edit,
      what: 'the name',
      notFor: ['visit'],
      headers: firstVersion,
      body: always({ name: 'New name' }),
    },
    {
      ...administer,
      what: 'who may export',
      headers: firstVersion,
      body: always({ exportRight: 'edit' }),
    },
  ],
  'PUT /api/boards/:board/media/:picture': {
    ...edit,
    status: 201,
    prepare: () => Promise.resolve({ picture: randomUUID() }),
  },
  'POST /api/boards/:board/templates/:template': {
    ...edit,
    status: 201,
    headers: newKey,
    prepare: () => Promise.resolve({ template: 'ideas' }),
  },
  'POST /api/boards/:board/own-templates/:template': {
    ...{ row: 'change', needs: 'edit', status: 201, notFor: ['guest'] },
    headers: newKey,
    prepare: templateForAll,
  },
  'POST /api/boards/:board/reactions/clear': {
    ...edit,
    status: 201,
    body: () => ({ objects: [randomUUID()] }),
  },
  'DELETE /api/boards/:board/reactions/clear/:step': {
    ...edit,
    status: 204,
    prepare: clearedReactions,
  },
  'PUT /api/boards/:board/workshop/presenter-notes/:frame': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: frame,
    body: always({ text: 'Smile' }),
  },
  'POST /api/boards/:board/rounds/:round/late': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: shownRound,
    body: () => ({
      ...{ id: randomUUID(), place: { x: 0, y: 0 } },
      look: { format: 'normal', scale: 1, color: 'straw' },
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    }),
  },
  'PUT /api/boards/:board/rounds/:round/done': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: round,
  },
  'DELETE /api/boards/:board/rounds/:round/done': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: round,
  },

  'GET /api/boards/:board/versions': lookBack,
  'POST /api/boards/:board/versions': [
    { ...keepVersion, status: 201, what: 'with a name', body: always({ name: 'Now' }) },
    { ...keepVersion, status: 201, what: 'before a great change', body: always({ name: null }) },
  ],
  'GET /api/boards/:board/versions/:version': { ...lookBack, prepare: version },
  'PATCH /api/boards/:board/versions/:version': {
    ...keepVersion,
    prepare: version,
    body: always({ name: 'Then' }),
  },
  'POST /api/boards/:board/versions/:version/restore': { ...keepVersion, prepare: version },
  'GET /api/boards/:board/deleted': lookBack,

  'PATCH /api/boards/:board/workshop': [
    { ...moderate, what: 'the question', body: always({ brief: 'What does a party need?' }) },
    { ...administer, what: 'who may edit', body: always({ isOpenForEditing: true }) },
  ],
  'PUT /api/boards/:board/workshop/timer': { ...moderate, body: always({ durationMs: minute }) },
  'DELETE /api/boards/:board/workshop/timer': { ...moderate, prepare: timer },
  'POST /api/boards/:board/workshop/time': {
    ...moderate,
    prepare: timer,
    body: always({ change: 'pause' }),
  },
  'PUT /api/boards/:board/workshop/agenda': {
    ...moderate,
    headers: () => ({ 'if-match': '"0"' }),
    body: always({ steps: [] }),
  },
  'POST /api/boards/:board/workshop/agenda/next': {
    ...moderate,
    prepare: agenda,
    body: always({ from: null }),
  },
  'PUT /api/boards/:board/workshop/moderator': {
    ...moderate,
    body: always({ person: accountOf('aylin') }),
  },
  'POST /api/boards/:board/workshop/moderator/request': { ...moderate, status: 204 },
  'POST /api/boards/:board/workshop/finish': moderate,
  'POST /api/boards/:board/rounds/preview': { ...moderate, body: always(wholeView) },
  'POST /api/boards/:board/rounds': { ...moderate, status: 201, body: always(wholeView) },
  'POST /api/boards/:board/rounds/:round/reveal': { ...moderate, prepare: round },
  'POST /api/boards/:board/rounds/:round/continue': { ...moderate, prepare: round },
  'POST /api/boards/:board/rounds/:round/off': { ...moderate, prepare: shownRound },
  'POST /api/boards/:board/votes': { ...moderate, status: 201, body: always(rules) },
  'POST /api/boards/:board/votes/:vote/close': { ...moderate, prepare: vote },
  'GET /api/boards/:board/reports': moderate,
  'POST /api/boards/:board/frames/:frame/hide': { ...moderate, status: 204, prepare: frame },
  'POST /api/boards/:board/objects/:object/hide': { ...moderate, status: 204, prepare: note },
  'DELETE /api/boards/:board/reports/:report': { ...moderate, status: 204, prepare: report },
  'DELETE /api/boards/:board/guests/:guest': { ...moderate, status: 204, prepare: guest },

  'GET /api/boards/:board/access': { ...administer, forVisit: true, beforeReason: true },
  'PATCH /api/boards/:board/access': {
    ...administer,
    status: 204,
    body: always({ memberDefault: 'view' }),
  },
  'PUT /api/boards/:board/access/:account': {
    ...administer,
    status: 204,
    prepare: () => Promise.resolve({ account: accountOf('lotte') }),
    body: always({ right: 'view' }),
  },
  'DELETE /api/boards/:board/access/:account': {
    ...administer,
    status: 204,
    prepare: entryOfLotte,
  },
  'POST /api/boards/:board/invitations': {
    ...administer,
    body: always({ person: accountOf('lotte'), right: 'view' }),
  },
  'POST /api/boards/:board/frames/:frame/show': {
    ...administer,
    status: 204,
    prepare: hiddenFrame,
  },
  'POST /api/boards/:board/objects/:object/show': {
    ...administer,
    status: 204,
    isKeptQuiet: true,
    prepare: hiddenNote,
  },
  'GET /api/boards/:board/access-requests': administer,
  'GET /api/boards/:board/links': administer,
  'POST /api/boards/:board/links': { ...administer, status: 201, body: newLink },
  'POST /api/boards/:board/links/:link/replace': { ...administer, status: 201, prepare: link },
  'DELETE /api/boards/:board/links/:link': { ...administer, status: 204, prepare: link },
  'PUT /api/boards/:board/workshop/facilitators': {
    ...administer,
    body: always({ mode: 'editors', named: [] }),
  },
  'GET /api/boards/:board/usage': administer,
  'POST /api/boards/:board/place/preview': { ...administer, body: inTeam },
  'PUT /api/boards/:board/place': { ...administer, body: inTeam },
  'DELETE /api/boards/:board/versions/:version': {
    ...administer,
    status: 204,
    prepare: version,
  },
  'POST /api/boards/:board/deleted/erase': {
    ...administer,
    status: 202,
    prepare: deletedNote,
    // The note was the first change and its deletion the second.
    body: always({ steps: [2] }),
  },
  'POST /api/boards/:board/trash': { ...administer, status: 204 },
  'DELETE /api/boards/:board/trash': { ...administer, status: 204, inTrash: true },
  'POST /api/boards/:board/erase': {
    ...administer,
    status: 202,
    inTrash: true,
    body: always({ name: 'Plans' }),
  },
};

export interface PlainAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** The answer without what differs with every request. */
export async function send(
  client: Client,
  route: string,
  { body, headers }: BoardRequest,
  place: Place,
  parts: Parts,
): Promise<PlainAnswer> {
  const [method = '', pattern = ''] = route.split(' ');
  const path = pattern
    .replace(':board', place.board)
    .replaceAll(/:(\w+)/g, (_all, name: string) => parts[name] ?? 'missing');
  if (route === 'PUT /api/boards/:board/media/:picture') return sendPicture(client, path);
  // Most of what is prepared is only named in the path, reports name it in the request.
  const sent = route === 'POST /api/boards/:board/reports' ? parts : body?.(place);
  return ask(client, method, path, {
    ...(sent !== undefined && {
      body: JSON.stringify(sent),
      headers: { 'content-type': 'application/json' },
    }),
    extra: headers?.() ?? {},
  });
}

function sendPicture(client: Client, path: string): Promise<PlainAnswer> {
  return ask(client, 'PUT', path, {
    body: new Uint8Array(pictures.png),
    headers: { 'content-type': 'image/png' },
    extra: {},
  });
}

/** In place of the number every request gets. */
const sameId = '00000000-0000-0000-0000-000000000000';

async function ask(
  client: Client,
  method: string,
  path: string,
  {
    body,
    headers,
    extra,
  }: {
    readonly body?: string | Uint8Array<ArrayBuffer>;
    readonly headers?: Readonly<Record<string, string>>;
    readonly extra: Readonly<Record<string, string>>;
  },
): Promise<PlainAnswer> {
  const answer = await fetch(new URL(path, client.url), {
    method,
    headers: { origin: new URL(client.url).origin, cookie: client.cookie, ...headers, ...extra },
    ...(body !== undefined && { body }),
  });
  const requestId = answer.headers.get('x-request-id') ?? '';
  const { 'x-request-id': _id, date: _date, ...others } = Object.fromEntries(answer.headers);
  const text = await answer.text();
  return { status: answer.status, headers: others, body: text.replaceAll(requestId, sameId) };
}

/** Routes the server registers for boards. */
export function isBoardRoute(route: string): route is BoardRoute {
  return route.includes('/boards/:board');
}
