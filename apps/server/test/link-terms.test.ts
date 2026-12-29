import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  auditPageSchema,
  boardDetailsSchema,
  createdLinkSchema,
  type CreatedLink,
  type ShareLinkWish,
} from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import { Client, type Answer } from './support/client.ts';
import { acceptLink, codeOf, createLink, dayMs, inTime, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  jonas,
  look,
  reset,
  revoke,
  server,
  setUp,
  sharingOf,
  stranger,
  tearDown,
  withOwnClock,
} from './support/sharing.ts';

const hourMs = 60 * 60 * 1000;

let board: Id;

beforeAll(setUp);

beforeEach(async () => {
  board = await aylin.createBoard();
});

afterEach(reset);

afterAll(tearDown);

async function create(wish: ShareLinkWish): Promise<CreatedLink> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/links`, { body: wish });
  return createdLinkSchema.parse(body);
}

function change(link: Id, wish: ShareLinkWish, by: Client = aylin): Promise<Answer> {
  return by.request('PUT', `/api/boards/${board}/links/${link}`, { body: wish });
}

/** `null` without access. */
async function rightOf(client: Client): Promise<string | null> {
  const { body } = await client.request('GET', `/api/boards/${board}`);
  return boardDetailsSchema.safeParse(body).data?.right ?? null;
}

it('ZUG-04: with viewing afterwards should lower the right of a guest and end it later', async () => {
  const { token } = await create({
    right: 'edit',
    expiresAt: inTime(dayMs),
    afterwards: 'view',
  });

  const rights = await withOwnClock(async (own) => {
    const guest = await joinedGuest(own.url, token);
    const before = await rightOf(guest);
    own.advanceTime(2 * dayMs);
    const lowered = await rightOf(guest);
    const seen = await look(new Client(own.url), token);
    own.advanceTime(365 * dayMs);
    return { before, lowered, seen, ended: await rightOf(guest) };
  });

  expect(rights).toMatchObject({
    before: 'edit',
    lowered: 'view',
    seen: { state: 'open', right: 'view' },
    ended: null,
  });
});

it('ZUG-04: with no access afterwards should end the access of a guest', async () => {
  const { token } = await create({
    right: 'edit',
    expiresAt: inTime(dayMs),
    afterwards: 'none',
  });

  const after = await withOwnClock(async (own) => {
    const guest = await joinedGuest(own.url, token);
    own.advanceTime(2 * dayMs);
    return rightOf(guest);
  });

  expect(after).toBeNull();
});

it('ZUG-04: with a link lowered while a guest has the board open should save no more', async () => {
  const { token } = await create({ right: 'edit', expiresAt: inTime(dayMs), afterwards: 'view' });

  const { right, results } = await withOwnClock(async (own) => {
    const connection = await LiveConnection.join(await joinedGuest(own.url, token), board);
    own.advanceTime(2 * dayMs);
    const access = await connection.next('access');
    connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
    return { ...access, ...(await connection.next('results')) };
  });

  expect(right).toBe('view');
  expect(results).toMatchObject([{ status: 'rejected', reason: 'forbidden' }]);
});

it('ZUG-04: with a link changed to viewing should tell a guest who has the board open at once', async () => {
  const { link, token } = await createLink(aylin, board, 'edit');
  const connection = await LiveConnection.join(await joinedGuest(server.url, token), board);

  await change(link.id, { right: 'view', expiresAt: link.expiresAt });

  expect((await connection.next('access')).right).toBe('view');
});

it('ZUG-04: with an end brought forward should close the board of a guest who has it open', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(30 * dayMs));

  const { reason } = await withOwnClock(async (own) => {
    const connection = await LiveConnection.join(await joinedGuest(own.url, token), board);
    await change(link.id, { right: 'edit', expiresAt: inTime(dayMs), afterwards: 'none' });
    own.advanceTime(2 * dayMs);
    return connection.next('bye');
  });

  expect(reason).toBe('no_access');
});

it('ZUG-04: with no access afterwards changed to viewing should keep a guest on the board', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(dayMs));

  const { right } = await withOwnClock(async (own) => {
    const connection = await LiveConnection.join(await joinedGuest(own.url, token), board);
    await change(link.id, { right: 'edit', expiresAt: inTime(dayMs), afterwards: 'view' });
    own.advanceTime(2 * dayMs);
    return connection.next('access');
  });

  expect(right).toBe('view');
});

it('ZUG-04: with a later end should let a guest stay beyond the first one', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(dayMs));
  const guest = await joinedGuest(server.url, token);

  await change(link.id, { right: 'edit', expiresAt: inTime(10 * dayMs) });

  const sessions = await server.database
    .selectFrom('session')
    .innerJoin('guest', 'guest.id', 'session.guest_id')
    .select('session.expires_at as end')
    .where('guest.link_id', '=', link.id)
    .execute();
  expect(await rightOf(guest)).toBe('edit');
  expect(sessions).toHaveLength(1);
  expect(sessions[0]?.end.getTime()).toBeGreaterThan(Date.now() + 9 * dayMs);
});

it('ZUG-04: with a changed link should list its new terms', async () => {
  const { link } = await createLink(aylin, board, 'edit');
  const viewOnlyFrom = inTime(3 * dayMs);

  await change(link.id, { right: 'comment', expiresAt: viewOnlyFrom, afterwards: 'view' });

  const { links } = await sharingOf(board);
  expect(links).toMatchObject([{ id: link.id, right: 'comment', viewOnlyFrom, state: 'active' }]);
});

it('ZUG-04: with a link nobody has used should let it lapse after 72 hours', async () => {
  const { link, token } = await createLink(aylin, board);

  const states = await withOwnClock(async (own) => {
    own.advanceTime(71 * hourMs);
    const before = await look(new Client(own.url), token);
    own.advanceTime(2 * hourMs);
    return [before.state, (await look(new Client(own.url), token)).state];
  });

  expect(link.unusedUntil).not.toBeNull();
  expect(states).toEqual(['open', 'ended']);
});

it('ZUG-04: with a longer time to wait should not let the link lapse before', async () => {
  const { link, token } = await createLink(aylin, board, 'edit', inTime(30 * dayMs));

  await change(link.id, { right: 'edit', expiresAt: link.expiresAt, unusedHours: 200 });

  const { state } = await withOwnClock((own) => {
    own.advanceTime(100 * hourMs);
    return look(new Client(own.url), token);
  });
  expect(state).toBe('open');
});

it.each([
  ['a guest', (token: string) => joinedGuest(server.url, token)],
  ['an account', (token: string) => acceptLink(jonas, token)],
])('ZUG-04: with a link used by %s should not let it lapse any more', async (_case, use) => {
  const { token } = await createLink(aylin, board);
  await use(token);

  const { state } = await withOwnClock((own) => {
    own.advanceTime(4 * dayMs);
    return look(new Client(own.url), token);
  });

  expect(state).toBe('open');
  expect((await sharingOf(board)).links).toMatchObject([{ unusedUntil: null }]);
});

it('VWC-01 AK1: with a link changed should record who, which one, the right and the end', async () => {
  const { link } = await createLink(aylin, board, 'edit');

  const expiresAt = inTime(3 * dayMs);
  const former = { expiresAt: link.expiresAt, viewOnlyFrom: link.viewOnlyFrom };

  await change(link.id, { right: 'view', expiresAt });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'before', 'after'])
    .where('action', '=', 'link.changed')
    .where('target_id', '=', link.id)
    .execute();
  expect(events).toEqual([
    {
      actor_id: accountOf('aylin'),
      before: { right: 'edit', ...former },
      after: { right: 'view', expiresAt, viewOnlyFrom: null },
    },
  ]);
});

it('VWC-01 AK1: with a link changed should show the administration only what is different', async () => {
  const { link } = await createLink(aylin, board, 'edit');
  const former = { expiresAt: link.expiresAt, viewOnlyFrom: link.viewOnlyFrom };
  const expiresAt = inTime(3 * dayMs);
  await change(link.id, { right: 'edit', expiresAt, afterwards: 'none' });
  await change(link.id, { right: 'view', expiresAt });
  const mira = await server.signIn('mira');

  const { items } = await mira.get('/api/organization/audit', auditPageSchema);

  const [right, end] = items.filter(
    ({ newAction, target }) => newAction === 'link.changed' && target.id === link.id,
  );
  expect(right).toMatchObject({ before: 'edit', after: 'view' });
  expect(right).not.toHaveProperty('linkEnds');
  expect(end).toMatchObject({
    ...{ before: null, after: null },
    linkEnds: { before: former, after: { expiresAt, viewOnlyFrom: null } },
  });
});

it('ZUG-04: with somebody who may not share the board should refuse to change a link', async () => {
  const { link, token } = await createLink(aylin, board, 'edit');
  await acceptLink(jonas, token);

  const answer = await change(link.id, { right: 'view', expiresAt: link.expiresAt }, jonas);

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect((await sharingOf(board)).links).toMatchObject([{ right: 'edit' }]);
});

it('ZUG-04: with a link that has ended should refuse to change it', async () => {
  const { link, token } = await createLink(aylin, board, 'edit');
  await revoke(board, link.id);

  const answer = await change(link.id, { right: 'edit', expiresAt: link.expiresAt });

  expect([answer.status, codeOf(answer)]).toEqual([410, 'link_ended']);
  expect((await look(stranger(), token)).state).toBe('ended');
});
