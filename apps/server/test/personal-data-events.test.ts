import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { idIn, type Client } from './support/client.ts';
import { dataPathOf, eventsOf, type DataEvent } from './support/data-file.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { saying, startThread } from './support/talk.ts';
import { without } from '@zukumi/model';

const path = dataPathOf(accountOf('aylin'));
let own: TestServer;
let administrator: Client;
let member: Client;

/** Mira gives Aylin rights in every way there is, and both mention others. */
beforeAll(async () => {
  own = await startServer();
  [administrator, member] = await Promise.all([own.signIn('mira'), own.signIn('aylin')]);
  const theirs = await administrator.createBoard('Plans');
  await administrator.share(theirs, accountOf('aylin'), 'edit');
  const { id: team } = await created('/api/teams', {
    name: 'Club',
    color: 'ocean',
    sign: 'leaf',
  });
  const { id: project } = await created(`/api/teams/${team}/projects`, { name: 'Spring' });
  await put(`/api/teams/${team}/members/${accountOf('aylin')}`, { role: 'member' });
  await put(`/api/projects/${project}/access/${accountOf('aylin')}`, { right: 'view' });
  await put(`/api/teams/${team}/members/${accountOf('emil')}`, { role: 'member' });
  await startThread(member, theirs, saying('Look: ', accountOf('mira')));
  await startThread(administrator, theirs, saying('Look: ', accountOf('aylin')));
});

afterAll(async () => {
  await own.close();
});

async function created(target: string, body: object): Promise<{ id: Id }> {
  const answer = await administrator.request('POST', target, { body });
  if (answer.status !== 201) throw new Error(`${target} failed with ${String(answer.status)}`);
  return { id: idIn(answer) };
}

async function put(target: string, body: object): Promise<void> {
  const { status } = await administrator.request('PUT', target, { body });
  if (status !== 204) throw new Error(`${target} failed with ${String(status)}`);
}

async function eventsIn(client: Client): Promise<Omit<DataEvent, 'at'>[]> {
  const { body } = await client.request('GET', '/api/me/data');
  return eventsOf(body).map((event) => without(event, 'at'));
}

it('VWC-04 AK2: should tell the affected person what has changed, but not who did it', async () => {
  const affected = { isOwnAction: false, isAffected: true };

  expect(await eventsIn(member)).toEqual([
    { action: 'board.access_changed', ...affected, before: null, after: 'edit' },
    { action: 'team.member_changed', ...affected, before: null, after: 'member' },
    { action: 'project.access_changed', ...affected, before: null, after: 'view' },
  ]);
});

it('VWC-04 AK2: should tell the acting person what was given, but not to whom', async () => {
  const events = await eventsIn(administrator);

  const given = events.filter(
    ({ action, isAffected }) => action.endsWith('_changed') && !isAffected,
  );
  expect(given.map(({ action, isOwnAction, after }) => [action, isOwnAction, after])).toEqual([
    ['board.access_changed', true, 'edit'],
    ['team.member_changed', true, 'member'],
    ['project.access_changed', true, 'view'],
    ['team.member_changed', true, 'member'],
  ]);
});

it.each([
  ['the own file of the affected person', 'aylin', '/api/me/data'],
  ['the own file of the acting person', 'mira', '/api/me/data'],
  ['the file for the administration', 'aylin', path],
] as const)('VWC-04 AK2: in %s should name nobody else', async (...[, about, target]) => {
  const client = target === path || about === 'mira' ? administrator : member;
  const others = await own.database
    .selectFrom('account')
    .select(['id', 'display_name', 'email'])
    .where('id', '<>', accountOf(about))
    .execute();

  const { status, body } = await client.request('GET', target);

  const file = JSON.stringify(body);
  const traces = others.flatMap((other) =>
    Object.values(other).filter((value) => value !== null && file.includes(value)),
  );
  expect(status).toBe(200);
  expect(others.length).toBeGreaterThan(3);
  expect(traces).toEqual([]);
});

it('VWC-04 AK2: with somebody removed from a team should tell them what ended, but not where', async () => {
  const separate = await startServer();
  const [owner, former] = await Promise.all([separate.signIn('aylin'), separate.signIn('emil')]);
  const made = await owner.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const team = idIn(made);
  const membership = `/api/teams/${team}/members/${accountOf('emil')}`;
  await owner.request('PUT', membership, { body: { role: 'member' } });
  const begun = await owner.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const place = idIn(begun);
  await owner.share(place, accountOf('emil'), 'full');
  await owner.request('DELETE', membership);

  const { body } = await former.request('GET', '/api/me/data');

  await separate.close();
  const events = eventsOf(body);
  expect(events.find(({ action }) => action === 'team.rights_removed')).toMatchObject({
    ...{ isOwnAction: false, isAffected: true },
    ...{ before: [{ type: 'board', right: 'full' }], after: null },
  });
  expect(JSON.stringify(events)).not.toContain(place);
});

it('VWC-04 AK2: with a board handed over should tell the new owner so, but not whose it was', async () => {
  const separate = await startServer();
  const [owner, former] = await Promise.all([separate.signIn('mira'), separate.signIn('aylin')]);
  const theirs = await former.createBoard();
  await former.share(theirs, accountOf('emil'), 'view');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  await owner.request('PUT', `${account}/block`);
  await owner.request('POST', `${account}/handover`, {
    body: { board: theirs, to: accountOf('emil') },
  });

  const { body } = await (await separate.signIn('emil')).request('GET', '/api/me/data');

  await separate.close();
  const events = eventsOf(body);
  expect(events).toMatchObject([
    { action: 'board.access_changed', after: 'view' },
    { action: 'board.owner_changed', isAffected: true, before: 'account', after: 'account' },
  ]);
  expect(JSON.stringify(events)).not.toContain(accountOf('aylin'));
});
