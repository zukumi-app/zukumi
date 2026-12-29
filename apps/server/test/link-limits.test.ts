import type { Id } from '@zukumi/model';
import {
  boardDetailsSchema,
  boardSharingSchema,
  organizationSchema,
  type BoardSharing,
  type OrganizationPatch,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Answer, Client } from './support/client.ts';
import { codeOf, createLink, dayMs, inTime, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let mira: Client;
let aylin: Client;
let board: Id;

// Settings apply to the whole organization, so every test gets one of its own.
beforeEach(async () => {
  server = await startServer();
  [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
  board = await aylin.createBoard();
});

afterEach(async () => {
  await server.close();
});

async function decide(patch: OrganizationPatch): Promise<void> {
  const { version } = await mira.get('/api/organization', organizationSchema);
  const { status } = await mira.request('PATCH', '/api/organization', {
    headers: { 'if-match': `"${String(version)}"` },
    body: patch,
  });
  if (status !== 200) throw new Error(`Changing the settings failed with ${String(status)}`);
}

function sharing(): Promise<BoardSharing> {
  return aylin.get(`/api/boards/${board}/links`, boardSharingSchema);
}

async function rightOf(client: Client): Promise<string> {
  return (await client.get(`/api/boards/${board}`, boardDetailsSchema)).right;
}

function ask(expiresAt: string): Promise<Answer> {
  return aylin.request('POST', `/api/boards/${board}/links`, {
    body: { right: 'view', expiresAt },
  });
}

it('VWC-02 AK1: with a lower limit for links should lower those that are in use at once', async () => {
  const { token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(server.url, token);
  const connection = await LiveConnection.join(guest, board);

  await decide({ highestLinkRight: 'comment' });

  const { right } = await connection.next('access');
  const { links, people, limits } = await sharing();
  connection.socket.close();
  expect(right).toBe('comment');
  expect(await rightOf(guest)).toBe('comment');
  expect(links).toMatchObject([{ right: 'comment' }]);
  expect(people).toMatchObject([{ right: 'comment' }]);
  expect(limits).toEqual({ right: 'comment', days: 90, longestDays: 365 });
});

it('VWC-02 AK1: with the limit raised again should give the right of the link back', async () => {
  const { token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(server.url, token);
  await decide({ highestLinkRight: 'view' });
  const lowered = await rightOf(guest);

  await decide({ highestLinkRight: 'edit' });

  expect([lowered, await rightOf(guest)]).toEqual(['view', 'edit']);
});

it('VWC-02 AK1: with a limit for links should not touch entries of people', async () => {
  await aylin.share(board, accountOf('jonas'), 'edit');
  const jonas = await server.signIn('jonas');

  await decide({ highestLinkRight: 'view' });

  expect(await rightOf(jonas)).toBe('edit');
});

it('VWC-02 AK1: with links valid for 14 days at most should refuse a longer one', async () => {
  await decide({ longestLinkDays: 14 });

  const [accepted, refused] = [await ask(inTime(14 * dayMs)), await ask(inTime(15 * dayMs))];

  expect([accepted.status, refused.status]).toEqual([201, 400]);
  expect(codeOf(refused)).toBe('invalid_request');
});

it('VWC-02 AK1: with a shorter limit should keep longer links and tell how many there are', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(60 * dayMs));

  await decide({ longestLinkDays: 7 });

  await joinedGuest(server.url, token);
  const { longerLinks } = await mira.get('/api/organization', organizationSchema);
  expect((await sharing()).links).toMatchObject([{ expiresAt: link.expiresAt, state: 'active' }]);
  expect(longerLinks).toBe(1);
});

it('VWC-02 AK1: with a shorter limit should give a replaced link no later end than a new one', async () => {
  const { link } = await createLink(aylin, board, 'edit', inTime(60 * dayMs));
  await decide({ longestLinkDays: 7 });

  await aylin.request('POST', `/api/boards/${board}/links/${link.id}/replace`);

  const replacement = (await sharing()).links.find(({ id }) => id !== link.id);
  expect(Date.parse(replacement?.expiresAt ?? '')).toBeLessThanOrEqual(Date.now() + 14 * dayMs);
  expect(Date.parse(replacement?.viewOnlyFrom ?? replacement?.expiresAt ?? '')).toBeLessThanOrEqual(
    Date.now() + 7 * dayMs,
  );
});

it('VWC-01 AK1: with links created, replaced and revoked should record each once and no secret', async () => {
  const { link, token } = await createLink(aylin, board, 'comment');
  const path = `/api/boards/${board}/links/${link.id}`;
  await aylin.request('POST', `${path}/replace`);
  await aylin.request('DELETE', path);
  await aylin.request('DELETE', path);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'target_id', 'before', 'after'])
    .where('target_type', '=', 'link')
    .orderBy('happened_at')
    .execute();

  const actor_id = accountOf('aylin');
  const replacement = (await sharing()).links.find(({ id }) => id !== link.id)?.id;
  const noValues = { before: null, after: null };
  expect(events.toSorted((a, b) => a.action.localeCompare(b.action))).toEqual(
    expect.arrayContaining([
      { ...noValues, action: 'link.created', actor_id, target_id: link.id, after: 'comment' },
      { ...noValues, action: 'link.created', actor_id, target_id: replacement, after: 'comment' },
      { ...noValues, action: 'link.replaced', actor_id, target_id: link.id },
      { ...noValues, action: 'link.revoked', actor_id, target_id: link.id, before: 'comment' },
    ]),
  );
  expect(events).toHaveLength(4);
  expect(JSON.stringify(events)).not.toContain(token);
});
