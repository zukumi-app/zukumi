import { randomBytes, randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { boardVersionSchema, teamSchema } from '@zukumi/model/service';
import type { Database } from '../../src/database/database.ts';
import { idIn, type Client } from '../../test/support/client.ts';
import { putLogo } from '../../test/support/logos.ts';
import { pictures } from '../../test/support/pictures.ts';
import { accountOf } from '../../test/support/server.ts';

export const boardName = 'Garden party';
/** Picture of the writing person. It tells who they are as well as their name does. */
export const writersPicture = randomUUID();

/** As after signing in through a provider that has a picture of the person. */
export async function givePicture(database: Database, account: Id): Promise<void> {
  await database
    .insertInto('account_picture')
    .values({
      ...{ id: writersPicture, account_id: account, type: 'image/webp', bytes: 1 },
      sha256: randomBytes(32),
    })
    .execute();
}

/** The board keeps who has changed what, so that this may not name the writing person either. */
export async function recordChanges(owner: Client, board: Id): Promise<void> {
  const { status } = await owner.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { recordsChanges: true },
  });
  if (status !== 200) throw new Error(`The setting was refused: ${String(status)}`);
}

export async function keepVersion(owner: Client, board: Id): Promise<Id> {
  const { body } = await owner.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'Before the round' },
  });
  return boardVersionSchema.parse(body).id;
}

export async function uploadPicture(owner: Client, board: Id): Promise<Id> {
  const id = randomUUID();
  const { status } = await fetch(new URL(`/api/boards/${board}/media/${id}`, owner.url), {
    method: 'PUT',
    headers: {
      cookie: owner.cookie,
      origin: new URL(owner.url).origin,
      'content-type': 'image/png',
    },
    body: new Uint8Array(pictures.png),
  });
  if (status !== 201) throw new Error(`The picture was not saved: ${String(status)}`);
  return id;
}

export async function startVote(owner: Client, board: Id): Promise<Id> {
  const rules = { question: 'Tent or terrace?', perPerson: 3, perObject: 1, guestsMayVote: true };
  const { status, body } = await owner.request('POST', `/api/boards/${board}/votes`, {
    body: { ...rules, frame: null, durationMs: null, endsAt: null },
  });
  if (status !== 201) throw new Error(`The vote did not start: ${String(status)}`);
  return idIn({ body });
}

export async function createTeam(owner: Client): Promise<{ team: Id; project: Id }> {
  const team = await createdBy(owner, '/api/teams', {
    name: 'Gardeners',
    color: 'ocean',
    sign: 'leaf',
  });
  const project = await createdBy(owner, `/api/teams/${team}/projects`, { name: 'Summer' });
  const { status } = await owner.request('PUT', `/api/teams/${team}/members/${accountOf('emil')}`, {
    body: { role: 'member' },
  });
  if (status !== 204) throw new Error(`The member was not added: ${String(status)}`);
  return { team, project };
}

export async function uploadLogo(owner: Client, team: Id): Promise<Id> {
  const { status, body } = await putLogo(owner, team);
  const { logo } = teamSchema.parse(body);
  if (logo === undefined) throw new Error(`The logo was not saved: ${String(status)}`);
  return logo;
}

export function createTeamBoard(owner: Client, team: Id, project: Id): Promise<Id> {
  const place = { type: 'team', team, project };
  return createdBy(owner, '/api/boards', { name: boardName, language: 'en', place });
}

async function createdBy(owner: Client, path: string, body: object): Promise<Id> {
  const headers = { 'idempotency-key': randomUUID() };
  const answer = await owner.request('POST', path, { body, headers });
  if (answer.status !== 201) throw new Error(`${path} failed with ${String(answer.status)}`);
  return idIn(answer);
}

export async function giveReason(administrator: Client, board: Id): Promise<void> {
  const { status } = await administrator.request('POST', `/api/boards/${board}/reason`, {
    body: { reason: 'security' },
  });
  if (status !== 204) throw new Error(`The reason was not accepted: ${String(status)}`);
}
