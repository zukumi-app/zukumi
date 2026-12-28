import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { notificationPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InvitationLimit } from '../src/requests/invitation-limit.ts';
import type { Client } from './support/client.ts';
import { countRows } from './support/keeper.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const mostNotFound = 20;
const mostInvitations = 100;
const hourMs = 60 * 60 * 1000;
const emil = { email: 'emil@example.org' };
let server: TestServer;
let aylin: Client;
let board: Id;

// The limits count for each person, so every test needs people who have not invited yet.
beforeEach(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  board = await aylin.createBoard();
});

afterEach(async () => {
  await server.close();
});

async function invite(whom: object, client = aylin, to = board): Promise<number> {
  const path = `/api/boards/${to}/invitations`;
  return (await client.request('POST', path, { body: { ...whom, right: 'view' } })).status;
}

const unknown = (count: number) => ({ email: `nobody.${String(count)}@example.org` });
const times = (count: number, status: number) => Array<number>(count).fill(status);

/** One after the other, as somebody would do it by hand. */
async function inviteAll(people: readonly object[]): Promise<number[]> {
  const statuses: number[] = [];
  for (const whom of people) statuses.push(await invite(whom));
  return statuses;
}

function tryAddresses(count: number): Promise<number[]> {
  return inviteAll(Array.from({ length: count }, (_, each) => unknown(each)));
}

/** People with an account, who are not part of the demo. */
async function addColleagues(count: number): Promise<{ person: Id }[]> {
  const people = Array.from({ length: count }, () => ({ person: randomUUID() }));
  await sql`
    insert into account
      (id, organization_id, issuer, subject, display_name, email, color, role, created_at)
    select id, organization_id, 'demo', id::text, 'Colleague', id || '@example.org', color, 'member', now()
    from unnest(${people.map(({ person }) => person)}::uuid[]) as id
    cross join (
      select organization_id, color from account where id = ${accountOf('aylin')}
    ) as known
  `.execute(server.database);
  return people;
}

it('ZUG-05 AK1: with 25 people invited to a workshop should let everybody in', async () => {
  const people = await addColleagues(25);

  const statuses = await inviteAll(people);

  expect(statuses).toEqual(times(25, 200));
});

it('ZUG-05 AK1: with 20 unknown addresses tried should answer the same to an unknown and a known one', async () => {
  const tried = await tryAddresses(mostNotFound);

  const next = await inviteAll([unknown(mostNotFound), emil, { person: accountOf('emil') }]);

  expect(tried).toEqual(times(mostNotFound, 400));
  expect(next).toEqual(times(3, 429));
  const other = await server.signIn('emil');
  expect((await other.request('GET', `/api/boards/${board}`)).status).toBe(404);
  expect(await other.get('/api/me/notifications', notificationPageSchema)).toMatchObject({
    items: [],
  });
});

it('ZUG-05 AK1: with addresses found in between should still stop after 20 unknown ones', async () => {
  const mixed = Array.from({ length: mostNotFound }, (_, each) => [unknown(each), emil]).flat();

  const statuses = await inviteAll(mixed);

  expect(statuses.filter((status) => status === 400)).toHaveLength(mostNotFound);
  // The last one comes after the twentieth unknown address.
  expect(statuses.filter((status) => status === 200)).toHaveLength(mostNotFound - 1);
  expect(statuses.at(-1)).toBe(429);
});

it('ZUG-05 AK1: with many unknown addresses at the same moment should answer about 20 only', async () => {
  const statuses = await Promise.all(
    Array.from({ length: 2 * mostNotFound }, (_, count) => invite(unknown(count))),
  );

  expect(statuses.toSorted((a, b) => a - b)).toEqual([
    ...times(mostNotFound, 400),
    ...times(mostNotFound, 429),
  ]);
});

it('ZUG-05 AK1: with the same person invited again and again should stop after 100', async () => {
  const statuses = await inviteAll(Array.from({ length: mostInvitations }, () => emil));

  expect(statuses).toEqual(times(mostInvitations, 200));
  expect(await invite(emil)).toBe(429);
});

it('ZUG-05 AK1: with invitations refused for another reason should not count them as unknown', async () => {
  const mira = await server.signIn('mira');
  const foreign = await mira.createBoard();
  for (let count = 0; count < mostNotFound; count += 1) await invite(emil, aylin, foreign);

  expect(await invite(unknown(0))).toBe(400);
});

it('ZUG-05 AK1: with the limit reached by one person should leave the others alone', async () => {
  await tryAddresses(mostNotFound + 1);
  const mira = await server.signIn('mira');

  const status = await invite(emil, mira, await mira.createBoard());

  expect(status).toBe(200);
});

it('ZUG-05 AK1: with an invitation that ends in the next hour should still answer about 20 there', async () => {
  const { promise: isFound, resolve: find } = Promise.withResolvers<undefined>();
  const slow = server.app.get(InvitationLimit).count(accountOf('aylin'), () => isFound);
  await vi.waitUntil(async () => (await countRows(server.database, 'invitation_count')) === 1);
  server.advanceTime(hourMs);
  const first = await invite(unknown(0));
  find(undefined);
  await slow;

  const next = await inviteAll(
    Array.from({ length: mostNotFound }, (_, each) => unknown(each + 1)),
  );

  expect([first, ...next]).toEqual([...times(mostNotFound, 400), 429]);
});

it('ZUG-05 AK1: with the hour over should allow inviting again', async () => {
  await tryAddresses(mostNotFound + 1);
  server.advanceTime(hourMs - 60_000);
  const before = await invite(emil);

  server.advanceTime(60_000);

  expect([before, await invite(emil)]).toEqual([429, 200]);
});
