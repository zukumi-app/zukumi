import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  idSchema,
  kinds,
  orderBetween,
  type Id,
  type NewObject,
  type Operation,
} from '@zukumi/model';
import {
  boardVersionSchema,
  createdLinkSchema,
  meSchema,
  voteInfoSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { z } from 'zod';
import { Documents } from '../../src/document/documents.ts';
import { newNote, transaction } from './changes.ts';
import type { Client } from './client.ts';
import { dayMs, joinedGuest } from './guests.ts';
import { sendPicture } from './plain-answer.ts';
import { startRound } from './rounds.ts';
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

async function made(owner: Client, method: string, path: string, body?: unknown): Promise<unknown> {
  const answer = await owner.request(method, path, { ...(body !== undefined && { body }) });
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${String(answer.status)}`);
  return answer.body;
}

/** What it takes to put something on a board. */
type Spot = Pick<Place, 'server' | 'board'>;

export async function change({ server, board }: Spot, ...operations: Operation[]): Promise<void> {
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
export async function recordedNote(place: Place): Promise<Parts> {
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
export async function hiddenFrame(place: Place): Promise<Parts> {
  const parts = await frame(place);
  await made(place.owner, 'POST', `/api/boards/${place.board}/frames/${parts.frame}/hide`);
  return parts;
}

export async function hiddenNote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  await made(place.owner, 'POST', `/api/boards/${place.board}/objects/${object}/hide`);
  return { object };
}

export const anywhere = (): Promise<{ frame: Id }> => Promise.resolve({ frame: randomUUID() });

async function thread(place: Place, author: Client): Promise<{ thread: Id; comment: Id }> {
  const started = await startThread(author, place.board, saying('Agreed'));
  return { thread: started.id, comment: firstComment(started) };
}
export const ownThread = (place: Place): Promise<{ thread: Id; comment: Id }> =>
  thread(place, place.asker);
export const foreignThread = (place: Place): Promise<{ thread: Id; comment: Id }> =>
  thread(place, place.owner);

export async function deletedComment(place: Place): Promise<Parts> {
  const own = await ownThread(place);
  const path = `/api/boards/${place.board}/comments/${own.thread}/${own.comment}`;
  await made(place.asker, 'DELETE', path);
  return own;
}

export async function deletedNote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  await change(place, { op: 'delete', object });
  return {};
}

export async function version({ owner, board }: Place): Promise<{ version: Id }> {
  const body = await made(owner, 'POST', `/api/boards/${board}/versions`, { name: 'Before' });
  return { version: boardVersionSchema.parse(body).id };
}

/** For the organization, so that everybody but guests can use it. */
export async function templateForAll({ server }: Place): Promise<{ template: Id }> {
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

export const newLink = (): { right: 'view'; expiresAt: string } => ({
  right: 'view',
  expiresAt: new Date(Date.now() + 60 * dayMs).toISOString(),
});

export async function link({ owner, board }: Place): Promise<{ link: Id; token: string }> {
  const body = await made(owner, 'POST', `/api/boards/${board}/links`, newLink());
  const created = createdLinkSchema.parse(body);
  return { link: created.link.id, token: created.token };
}

export async function guest(place: Place): Promise<Parts> {
  const visitor = await joinedGuest(place.server.url, (await link(place)).token);
  return { guest: (await visitor.get('/api/me', meSchema)).person.id };
}

export async function picture({ owner, board }: Place): Promise<Parts> {
  const id = randomUUID();
  const { status } = await sendPicture(owner, `/api/boards/${board}/media/${id}`);
  if (status !== 201) throw new Error('The picture was refused');
  return { picture: id };
}

export async function entryOfLotte({ owner, board }: Place): Promise<Parts> {
  await owner.share(board, accountOf('lotte'), 'view');
  return { account: accountOf('lotte') };
}

const reportsSchema = z.object({ reports: z.array(z.object({ id: idSchema })) });

export async function report(place: Place): Promise<Parts> {
  const path = `/api/boards/${place.board}/reports`;
  await made(place.owner, 'POST', path, await note(place));
  // Shown after a while, so that nobody can tell who was there.
  place.server.advanceTime(6 * minute);
  const { reports } = reportsSchema.parse(await made(place.owner, 'GET', path));
  return { report: idSchema.parse(reports[0]?.id) };
}

export async function clearedReactions(place: Place): Promise<Parts> {
  const { object } = await note(place);
  const path = `/api/boards/${place.board}/reactions/clear`;
  const body = await made(place.owner, 'POST', path, { objects: [object] });
  return { step: z.object({ id: idSchema }).parse(body).id };
}

export const rules = {
  ...{ question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true },
  ...{ frame: null, durationMs: null, endsAt: null },
};

export async function vote(place: Place): Promise<Parts> {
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

export async function shownRound(place: Place): Promise<Parts> {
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

export async function timer({ owner, board }: Place): Promise<Parts> {
  await made(owner, 'PUT', `/api/boards/${board}/workshop/timer`, { durationMs: 60 * minute });
  return {};
}

export async function agenda({ owner, board }: Place): Promise<Parts> {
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
