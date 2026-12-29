import { randomUUID } from 'node:crypto';
import { personColors } from '@zukumi/model';
import {
  accessListSchema,
  boardDetailsSchema,
  boardPageSchema,
  createdLinkSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { PresentPeople } from '../src/bus/present-people.ts';
import { connect } from '../src/database/database.ts';
import { asApplication } from './database.ts';
import { repeat } from './support/batches.ts';
import { Client, type Answer } from './support/client.ts';
import {
  acceptLink,
  codeOf,
  createLink,
  dayMs,
  inTime,
  join,
  joinedGuest,
} from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  aylin,
  jonas,
  withOwnClock,
  sharingOf,
  openLink,
  look,
  stranger,
  revoke,
  replace,
  setUp,
  reset,
  tearDown,
} from './support/sharing.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

// Links

it('ZUG-04 AK1: with a new link should tell its right, its end and how many people have used it', async () => {
  const board = await aylin.createBoard();
  const expiresAt = inTime(7 * dayMs);
  const { link, token } = await createLink(aylin, board, 'comment', expiresAt);
  await Promise.all([joinedGuest(server.url, token), acceptLink(jonas, token)]);

  const { links } = await sharingOf(board);

  expect(links).toEqual([
    {
      id: link.id,
      right: 'comment',
      chosenRight: 'comment',
      expiresAt,
      viewOnlyFrom: null,
      unusedUntil: null,
      createdBy: { id: accountOf('aylin'), name: 'Aylin Torun', color: 'violet', label: null },
      usedBy: 2,
      state: 'active',
    },
  ]);
});

it('ZUG-04 AK4: with a link created should store its secret only as a hash and never repeat it', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);

  const { body } = await aylin.request('GET', `/api/boards/${board}/links`);

  const rows = await server.database
    .selectFrom('share_link')
    .selectAll()
    .where('board_id', '=', board)
    .execute();
  expect(token).toMatch(/^[\w-]{43}$/);
  expect(JSON.stringify(body)).not.toContain(token);
  expect(rows.map(({ token_hash }) => token_hash.length)).toEqual([32]);
  expect(rows[0]?.token_hash.toString('base64url')).not.toBe(token);
});

it.each([
  ['that has passed', 400, -1_000],
  ['in exactly 365 days', 201, 365 * dayMs],
  ['in 365 days by a clock that is two minutes ahead', 201, 365 * dayMs + 2 * 60_000],
  ['in 365 days and ten minutes', 400, 365 * dayMs + 10 * 60_000],
])('ZUG-04: with an end %s should answer %i', async (...[, status, milliseconds]) => {
  const board = await aylin.createBoard();

  const answer = await withOwnClock(async (own) => {
    const owner = await own.signIn('aylin');
    return owner.request('POST', `/api/boards/${board}/links`, {
      body: { right: 'view', expiresAt: inTime(milliseconds) },
    });
  });

  expect(answer.status).toBe(status);
});

it('with a valid link should tell somebody new what it opens', async () => {
  const board = await aylin.createBoard('Autumn plan');
  const { token } = await createLink(aylin, board, 'comment');

  const invitation = await look(stranger(), token);

  expect(invitation).toEqual({
    state: 'open',
    boardName: 'Autumn plan',
    invitedBy: 'Aylin Torun',
    right: 'comment',
    guests: 'allowed',
    defaultLanguage: 'en',
    you: 'unknown',
  });
});

it('ZUG-04 AK2: with a revoked link should tell whom to ask and nothing about the board', async () => {
  const board = await aylin.createBoard('Autumn plan');
  const { link, token } = await createLink(aylin, board);
  await revoke(board, link.id);

  const { status, body } = await openLink(stranger(), token);

  expect(status).toBe(200);
  expect(body).toEqual({ state: 'ended', contact: 'Aylin Torun' });
});

it('ZUG-04 AK2: with an expired link should tell whom to ask and nothing about the board', async () => {
  const board = await aylin.createBoard('Autumn plan');
  const { token } = await createLink(aylin, board, 'edit', inTime(dayMs));

  const body = await withOwnClock(async (own) => {
    own.advanceTime(dayMs);
    return (await openLink(new Client(own.url), token)).body;
  });

  expect(body).toEqual({ state: 'ended', contact: 'Aylin Torun' });
});

it.each([
  ['unknown', 'A'.repeat(43)],
  ['damaged', 'half a link'],
])('with an %s secret should say that there is no such link', async (...[, token]) => {
  const visitor = stranger();

  const answers = await Promise.all([openLink(visitor, token), join(visitor, token)]);

  expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual([
    [404, 'not_found'],
    [404, 'not_found'],
  ]);
});

it.each([
  ['revoked', revoke],
  ['replaced', replace],
])('with a link %s in the meantime should admit nobody new', async (...[, end]) => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board);
  await end(board, link.id);

  const answers = await Promise.all([
    join(stranger(), token),
    jonas.request('POST', '/api/invitations/accept', { body: { token } }),
  ]);

  expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual([
    [410, 'link_ended'],
    [410, 'link_ended'],
  ]);
  expect((await jonas.request('GET', `/api/boards/${board}`)).status).toBe(404);
});

it('ZUG-04 AK3: with a revoked link should end the access of everybody who came through it', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token);
  await acceptLink(jonas, token);

  await revoke(board, link.id);

  expect((await guest.request('GET', `/api/boards/${board}`)).status).toBe(401);
  expect((await jonas.request('GET', `/api/boards/${board}`)).status).toBe(404);
});

it('ZUG-06 AK7: with a replaced link should keep whoever is there and open the new one', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token);

  const answer = await replace(board, link.id);

  const { token: newToken } = createdLinkSchema.parse(answer.body);
  const { links } = await sharingOf(board);
  expect(answer.status).toBe(201);
  expect(links.map(({ state, right, expiresAt }) => [state, right, expiresAt])).toEqual([
    ['active', 'comment', link.expiresAt],
    ['replaced', 'comment', link.expiresAt],
  ]);
  expect((await guest.request('GET', `/api/boards/${board}`)).status).toBe(200);
  expect(await look(guest, token)).toMatchObject({ state: 'open', you: 'guest_of_this_link' });
  expect(await look(stranger(), token)).toEqual({ state: 'ended', contact: 'Aylin Torun' });
  expect(await look(stranger(), newToken)).toMatchObject({ state: 'open', you: 'unknown' });
});

it('with a replaced link revoked should end the access of those who stayed', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token);
  await replace(board, link.id);

  await revoke(board, link.id);

  expect((await guest.request('GET', '/api/me')).status).toBe(401);
});

it('with a link that has ended should refuse to replace it', async () => {
  const board = await aylin.createBoard();
  const { link } = await createLink(aylin, board);
  await revoke(board, link.id);

  const answer = await replace(board, link.id);

  expect([answer.status, codeOf(answer)]).toEqual([410, 'link_ended']);
});

it.each([
  ['revoke', revoke],
  ['replace', replace],
])('with the link of another board should refuse to %s it', async (...[, change]) => {
  const [board, other] = await Promise.all([aylin.createBoard(), aylin.createBoard()]);
  const { link } = await createLink(aylin, other);

  const { status } = await change(board, link.id);

  expect(status).toBe(404);
  expect((await sharingOf(other)).links).toMatchObject([{ id: link.id, state: 'active' }]);
});

// Accounts with a link

it('ZUG-12 AK2: with an account that has opened a link should tell where its right comes from', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board, 'edit');
  await aylin.share(board, accountOf('jonas'), 'view');
  await acceptLink(jonas, token);

  const { people } = await sharingOf(board);

  const person = { id: accountOf('jonas'), name: 'Jonas Perlich', color: 'ocean', label: null };
  expect(people).toEqual([{ person, right: 'edit', link: link.id, withoutLink: 'view' }]);
});

it('ZUG-04 AK3: with several ways to a board should tell what each person keeps without the link', async () => {
  const board = await aylin.createBoard();
  const people = ['jonas', 'emil', 'lotte', 'mira'] as const;
  const [viewer, other, twice, only] = await Promise.all([
    server.signIn('jonas'),
    server.signIn('emil'),
    server.signIn('lotte'),
    server.signIn('mira'),
  ]);
  const { link, token } = await createLink(aylin, board, 'edit', inTime(5 * dayMs));
  const { token: weaker } = await createLink(aylin, board, 'comment');
  const { token: same } = await createLink(aylin, board, 'edit', inTime(3 * dayMs));
  await aylin.share(board, accountOf('jonas'), 'view');
  for (const person of [viewer, other, twice, only]) await acceptLink(person, token);
  await acceptLink(other, weaker);
  await acceptLink(twice, same);
  const told = new Map(
    (await sharingOf(board)).people.map((entry) => [entry.person.id, entry.withoutLink]),
  );

  await revoke(board, link.id);

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  const kept = new Map(entries.map(({ person, right }) => [person.id, right]));
  const ids = people.map((name) => accountOf(name));
  expect(ids.map((id) => told.get(id))).toEqual(['view', 'comment', 'edit', 'none']);
  expect(ids.map((id) => kept.get(id) ?? 'none')).toEqual(['view', 'comment', 'edit', 'none']);
});

it('ZUG-10 AK1: with an entry that allows more should keep it and not name the link as the reason', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'view');
  await aylin.share(board, accountOf('jonas'), 'edit');
  await acceptLink(jonas, token);

  const { right } = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);

  expect(right).toBe('edit');
  expect((await sharingOf(board)).people).toEqual([]);
});

it('with several links should give the highest right and fall back when it ends', async () => {
  const board = await aylin.createBoard();
  const { token: weak } = await createLink(aylin, board, 'view', inTime(3 * dayMs));
  const { link, token: strong } = await createLink(aylin, board, 'edit', inTime(5 * dayMs));
  await acceptLink(jonas, strong);
  await acceptLink(jonas, weak);
  const before = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);

  await revoke(board, link.id);

  const after = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);
  expect([before.right, after.right]).toEqual(['edit', 'view']);
});

it('with an account that has opened a link should list the board until the link ends', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board);
  const isListed = async (): Promise<boolean> => {
    const { items } = await jonas.get('/api/boards', boardPageSchema);
    return items.some(({ id }) => id === board);
  };
  const before = await isListed();
  await acceptLink(jonas, token);
  const during = await isListed();

  await revoke(board, link.id);

  expect([before, during, await isListed()]).toEqual([false, true, false]);
});

it('ZUG-10 AK4: with a link opened while the board is open should raise the right at once', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  await aylin.share(board, accountOf('jonas'), 'view');
  const connection = await LiveConnection.join(jonas, board);

  await acceptLink(jonas, token);

  const { right } = await connection.next('access');
  connection.socket.close();
  expect(right).toBe('edit');
});

it('with an account should say that the person is signed in', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());

  expect(await look(jonas, token)).toMatchObject({ state: 'open', you: 'signed_in' });
});

// Limits

it('with 200 guests within an hour should refuse the next one until the hour is over', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board);
  await sql`
    insert into guest (id, link_id, name, color, preferences, created_at, seen_at)
    select gen_random_uuid(), ${link.id}::uuid, 'Robin', ${personColors[0]}, '{}', ${inTime(0)}, ${inTime(0)}
    from generate_series(1, 200)
  `.execute(server.database);

  const [refused, later] = await withOwnClock(async (own) => {
    const now = await join(new Client(own.url), token);
    own.advanceTime(60 * 60_000);
    return [now, await join(new Client(own.url), token)];
  });

  expect([refused.status, codeOf(refused)]).toEqual([409, 'too_many_guests']);
  expect(later.status).toBe(200);
});

it('with 100 guests on the board at once should refuse the next one', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const present = server.app.get(PresentPeople);
  present.report(
    board,
    randomUUID(),
    Array.from({ length: 100 }, () => ({
      id: randomUUID(),
      name: 'Robin',
      color: 'ocean',
      label: 'guest',
    })),
  );
  await vi.waitUntil(async () => (await present.on([board])).get(board)?.length === 100);

  const answer = await join(stranger(), token);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'too_many_guests']);
});

it('with 300 visits from one address within a minute should refuse the next one', async () => {
  const visitor = stranger();
  const visit = (): Promise<Answer> =>
    visitor.request('POST', '/api/invitations', {
      body: { token: 'unknown' },
      headers: { 'x-forwarded-for': '198.51.100.7' },
    });
  await repeat(300, visit);

  const answer = await visit();

  expect([answer.status, codeOf(answer)]).toEqual([429, 'rate_limited']);
});

it.each([
  ['remove the organization', 'delete from organization'],
  [
    'create another organization',
    "insert into organization (id, name, default_language) values (gen_random_uuid(), 'x', 'en')",
  ],
  ['remove a link', 'delete from share_link'],
  ['remove a guest', 'delete from guest'],
])('with the role of the running server should not let it %s', async (...[, statement]) => {
  const application = connect(asApplication(server.databaseUrl));

  const attempt = sql.raw(statement).execute(application);

  await expect(attempt).rejects.toMatchObject({ code: '42501' });
  await application.destroy();
});
