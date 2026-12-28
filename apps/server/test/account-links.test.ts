import type { Id } from '@zukumi/model';
import {
  belongingsSchema,
  boardSharingSchema,
  invitationSchema,
  type CreatedLink,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Client, type Answer } from './support/client.ts';
import { codeOf, createLink, fromNewAddress, joinedGuest } from './support/guests.ts';
import { tablesWith } from './support/keeper.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const aylinsAccount = `/api/organization/accounts/${accountOf('aylin')}`;
let server: TestServer;
/** Owner of the organization and of the board. */
let mira: Client;
/** Shares the board of somebody else. */
let aylin: Client;
let board: Id;
let created: CreatedLink;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
  board = await mira.createBoard();
  await mira.share(board, accountOf('aylin'), 'full');
  created = await createLink(aylin, board, 'edit');
});

afterEach(async () => {
  await server.close();
});

async function block(): Promise<void> {
  const { status } = await mira.request('PUT', `${aylinsAccount}/block`);
  if (status !== 204) throw new Error(`Blocking failed with ${String(status)}`);
}

/** What stays after the keeper has deleted the account. */
async function deleteAccount(): Promise<void> {
  await sql`
    alter table share_link drop constraint if exists share_link_created_by_fkey
  `.execute(server.database);
  await sql`
    insert into former_person (id, kind) values (${accountOf('aylin')}, 'member')
  `.execute(server.database);
  await sql`delete from account where id = ${accountOf('aylin')}`.execute(server.database);
}

async function countLinks(): Promise<number> {
  const belongings = await mira.get(`${aylinsAccount}/belongings`, belongingsSchema);
  return belongings.linksOnOtherBoards;
}

function openLink(): Promise<Answer> {
  return new Client(server.url).request('POST', '/api/invitations', {
    body: { token: created.token },
    headers: fromNewAddress(),
  });
}

it('VWC-04: with links on own and other boards should count the valid ones on boards of others', async () => {
  await createLink(aylin, await aylin.createBoard());
  const { link: revoked } = await createLink(aylin, board);
  await aylin.request('DELETE', `/api/boards/${board}/links/${revoked.id}`);
  await createLink(mira, board);

  expect(await countLinks()).toBe(1);
});

it('VWC-04: with an account that is not blocked should refuse to revoke its links', async () => {
  const answer = await mira.request('DELETE', `${aylinsAccount}/links`);

  expect([answer.status, codeOf(answer)]).toEqual([400, 'invalid_request']);
  expect(await countLinks()).toBe(1);
});

it('VWC-04: with somebody who is no administrator should refuse to revoke links', async () => {
  const emil = await server.signIn('emil');

  const { status } = await emil.request('DELETE', `${aylinsAccount}/links`);

  expect(status).toBe(403);
});

it('VWC-03 AK4: with the links of a blocked account revoked should end the access of their guests at once', async () => {
  const { token: other } = await createLink(mira, board);
  const [guest, unaffected] = [
    await joinedGuest(server.url, created.token),
    await joinedGuest(server.url, other),
  ];
  const connection = await LiveConnection.join(guest, board);
  await block();

  const { status } = await mira.request('DELETE', `${aylinsAccount}/links`);

  const { reason } = await connection.next('bye');
  expect([status, reason]).toEqual([204, 'no_access']);
  expect((await unaffected.request('GET', `/api/boards/${board}`)).status).toBe(200);
  expect(await countLinks()).toBe(0);
});

it('VWC-01 AK1: with links of an account revoked should record who has done it and no secret', async () => {
  await block();
  await mira.request('DELETE', `${aylinsAccount}/links`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_id', 'before'])
    .where('action', '=', 'link.revoked')
    .execute();

  expect(events).toEqual([
    { actor_id: accountOf('mira'), target_id: created.link.id, before: 'edit' },
  ]);
  expect(JSON.stringify(events)).not.toContain(created.token);
});

it('ZUG-04 AK2: with the creator blocked should keep the link and name the owner of the board', async () => {
  await block();

  const { body } = await openLink();

  expect(invitationSchema.parse(body)).toMatchObject({
    state: 'open',
    invitedBy: 'Mira Sandhoff',
  });
});

it('SPR-04 AK1: with the creator deleted should keep the link and list a former member', async () => {
  await deleteAccount();

  const { links } = await mira.get(`/api/boards/${board}/links`, boardSharingSchema);

  expect(links).toMatchObject([
    { id: created.link.id, state: 'active', createdBy: { name: null, label: 'former_member' } },
  ]);
});

it('ZUG-04 AK5: with the creator deleted should still let people in and name the owner of the board', async () => {
  await deleteAccount();

  const guest = await joinedGuest(server.url, created.token);

  expect((await guest.request('GET', `/api/boards/${board}`)).status).toBe(200);
  expect(invitationSchema.parse((await openLink()).body)).toMatchObject({
    state: 'open',
    invitedBy: 'Mira Sandhoff',
  });
});

it('VWC-04 AK1: with the creator deleted should keep an id at the link that leads to no name and no address', async () => {
  const { database } = server;
  await database
    .updateTable('account')
    .set({ email: 'aylin@example.org' })
    .where('id', '=', accountOf('aylin'))
    .execute();
  await deleteAccount();

  const { created_by: creator } = await database
    .selectFrom('share_link')
    .select('created_by')
    .where('id', '=', created.link.id)
    .executeTakeFirstOrThrow();

  const left = await database
    .selectFrom('former_person')
    .selectAll()
    .where('id', '=', creator)
    .execute();
  expect(left).toEqual([{ id: accountOf('aylin'), kind: 'member' }]);
  expect(await tablesWith(database, 'Torun')).toEqual([]);
  expect(await tablesWith(database, 'aylin@example.org')).toEqual([]);
});

it('ZUG-04 AK2, AK5: with the link of a deleted account revoked should name the owner of the board', async () => {
  await deleteAccount();

  const { status } = await mira.request('DELETE', `/api/boards/${board}/links/${created.link.id}`);

  expect(status).toBe(204);
  expect((await openLink()).body).toEqual({ state: 'ended', contact: 'Mira Sandhoff' });
});
