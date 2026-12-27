import { randomUUID } from 'node:crypto';
import {
  boardDetailsSchema,
  boardPageSchema,
  boardSharingSchema,
  invitationSchema,
  meSchema,
  personColors,
  type BoardSharing,
  type Id,
  type Invitation,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { PresentPeople } from '../src/bus/present-people.ts';
import { connect } from '../src/database/database.ts';
import { knownPeople } from '../src/identity/people.ts';
import { asApplication } from './database.ts';
import { newNote, transaction } from './support/changes.ts';
import { repeat } from './support/batches.ts';
import { Client, type Answer } from './support/client.ts';
import {
  acceptLink,
  codeOf,
  createLink,
  dayMs,
  fromNewAddress,
  inTime,
  join,
  joinedGuest,
} from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterEach(() => {
  // The limit of requests per person starts over.
  server.advanceTime(60_000);
});

afterAll(async () => {
  await server.close();
});

/** Server of its own on the same data, for tests that move the clock by days. */
async function withOwnClock<T>(test: (own: TestServer) => Promise<T>): Promise<T> {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  try {
    return await test(own);
  } finally {
    await own.close();
  }
}

function sharingOf(board: Id): Promise<BoardSharing> {
  return aylin.get(`/api/boards/${board}/links`, boardSharingSchema);
}

function openLink(client: Client, token: string): Promise<Answer> {
  return client.request('POST', '/api/invitations', { body: { token }, headers: fromNewAddress() });
}

async function look(client: Client, token: string): Promise<Invitation> {
  return invitationSchema.parse((await openLink(client, token)).body);
}

function stranger(): Client {
  return new Client(server.url);
}

function revoke(board: Id, link: Id): Promise<Answer> {
  return aylin.request('DELETE', `/api/boards/${board}/links/${link}`);
}

function replace(board: Id, link: Id): Promise<Answer> {
  return aylin.request('POST', `/api/boards/${board}/links/${link}/replace`);
}

async function idOf(client: Client): Promise<Id> {
  return (await client.get('/api/me', meSchema)).person.id;
}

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
      expiresAt,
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
  ['in exactly 90 days', 201, 90 * dayMs],
  ['in 90 days by a clock that is two minutes ahead', 201, 90 * dayMs + 2 * 60_000],
  ['in 90 days and ten minutes', 400, 90 * dayMs + 10 * 60_000],
])('ZUG-04: with an end %s should answer %i', async (_case, status, milliseconds) => {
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
])('with an %s secret should say that there is no such link', async (_case, token) => {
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
])('with a link %s in the meantime should admit nobody new', async (_case, end) => {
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

  const { token: newToken } = answer.body as { token: string };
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
])('with the link of another board should refuse to %s it', async (_case, change) => {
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
  expect(people).toEqual([{ person, right: 'edit', link: link.id }]);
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

// Guests

it.each([
  ['nobody is signed in, perhaps no longer', stranger],
  ['somebody else is signed in', () => server.signIn('jonas')],
])(
  'ZUG-06: with a guest joining where %s should make the browser forget the pictures of others',
  async (_, find) => {
    const { token } = await createLink(aylin, await aylin.createBoard());
    const visitor = await find();

    const { headers } = await join(visitor, token, 'Robin Falk');

    expect(headers.get('clear-site-data')).toBe('"cache"');
  },
);

it('ZUG-06: with a guest coming back should keep what the browser knows', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guest = await joinedGuest(server.url, token);

  const { status, headers } = await join(guest, token, 'Robin Falk');

  expect(status).toBe(200);
  expect(headers.get('clear-site-data')).toBeNull();
});

it('ZUG-06 AK1: with a name given should open the board to a guest', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  const visitor = stranger();

  const { status, body, headers } = await join(visitor, token, 'Robin Falk');

  const me = await visitor.get('/api/me', meSchema);
  const { right } = await visitor.get(`/api/boards/${board}`, boardDetailsSchema);
  expect([status, body]).toEqual([200, { board }]);
  expect(headers.get('set-cookie')).toMatch(/; HttpOnly; SameSite=Lax$/);
  expect(me).toMatchObject({
    role: 'link_guest',
    board,
    person: { name: 'Robin Falk', label: 'guest' },
    preferences: { language: 'de' },
  });
  expect(right).toBe('edit');
});

it('with guests who join one after the other should give them different colours', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guests = [await joinedGuest(server.url, token), await joinedGuest(server.url, token)];

  const people = await Promise.all(guests.map((guest) => guest.get('/api/me', meSchema)));

  expect(new Set(people.map(({ person }) => person.color)).size).toBe(2);
});

it('ZUG-06 AK2: with a guest asking for another board should answer as if there was none', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const other = await aylin.createBoard();
  const guest = await joinedGuest(server.url, token);

  const answers = await Promise.all(
    [other, randomUUID()].map((board) => guest.request('GET', `/api/boards/${board}`)),
  );
  const connecting = LiveConnection.open(guest, other);

  await expect(connecting).rejects.toThrow('Refused with 404');
  expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual([
    [404, 'not_found'],
    [404, 'not_found'],
  ]);
});

it('ZUG-06 AK3: with a guest on the board should tell everybody that it is a guest', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token, 'Aylin Torun');
  const theirs = await LiveConnection.join(guest, board);

  const own = await LiveConnection.join(aylin, board);

  const { people } = await own.next('welcome');
  theirs.socket.close();
  own.socket.close();
  expect(people.map(({ name, label }) => [name, label])).toEqual([
    ['Aylin Torun', 'guest'],
    ['Aylin Torun', null],
  ]);
});

it('ZUG-06 AK4: with the same browser coming back should be the same person', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token, 'Robin');
  const before = await idOf(guest);

  const { body } = await join(guest, token, 'Somebody else');

  expect(body).toEqual({ board });
  expect(await look(guest, token)).toMatchObject({ you: 'guest_of_this_link' });
  expect(await guest.get('/api/me', meSchema)).toMatchObject({
    person: { id: before, name: 'Robin' },
  });
});

it('ZUG-06 AK4: with a guest opening the link again should lead back to the board without a name', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token);

  const answer = await guest.request('POST', '/api/invitations/accept', { body: { token } });

  expect([answer.status, answer.body]).toEqual([200, { board }]);
});

it('with a guest accepting the link of another board should ask for a new visit', async () => {
  const [first, second] = await Promise.all([aylin.createBoard(), aylin.createBoard()]);
  const { token: own } = await createLink(aylin, first);
  const { token: other } = await createLink(aylin, second);
  const guest = await joinedGuest(server.url, own);

  const answer = await guest.request('POST', '/api/invitations/accept', { body: { token: other } });

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
});

it('with the link of another board should make a new guest and end the session of the old one', async () => {
  const [first, second] = await Promise.all([aylin.createBoard(), aylin.createBoard()]);
  const links = [await createLink(aylin, first), await createLink(aylin, second)];
  const guest = await joinedGuest(server.url, links[0]?.token ?? '');
  const before = await idOf(guest);
  const copy = stranger();
  copy.cookie = guest.cookie;

  await join(guest, links[1]?.token ?? '');

  expect(await idOf(guest)).not.toBe(before);
  expect((await copy.request('GET', '/api/me')).status).toBe(401);
});

it.each([
  ['29 days', 29 * dayMs, 200],
  ['30 days', 30 * dayMs + 1_000, 401],
])('ZUG-06 AK4: with a guest away for %s should answer %i', async (_case, away, status) => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit', inTime(80 * dayMs));

  const answer = await withOwnClock(async (own) => {
    const guest = await joinedGuest(own.url, token);
    own.advanceTime(away);
    return guest.request('GET', '/api/me');
  });

  expect(answer.status).toBe(status);
});

it('ZUG-06 AK4: with a guest who comes back now and then should keep the session', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit', inTime(80 * dayMs));

  const answer = await withOwnClock(async (own) => {
    const guest = await joinedGuest(own.url, token);
    own.advanceTime(20 * dayMs);
    await guest.request('GET', '/api/me');
    own.advanceTime(20 * dayMs);
    return guest.request('GET', '/api/me');
  });

  expect(answer.status).toBe(200);
});

it.each([
  ['29 days', 29 * dayMs, { name: 'Robin', label: 'guest' }],
  ['30 days', 30 * dayMs, { name: null, label: 'former_guest' }],
])(
  'ZUG-06 AK5: with a link that ended %s ago should name its guest accordingly',
  async (_case, ago, expected) => {
    const { token, link } = await createLink(aylin, await aylin.createBoard());
    const guest = await idOf(await joinedGuest(server.url, token, 'Robin'));
    const later = new Date(new Date(link.expiresAt).getTime() + ago);

    const known = await knownPeople(server.database, [guest], later);

    expect(known.get(guest)?.ref).toMatchObject(expected);
  },
);

it('ZUG-06 AK5: with a guest removed should still name them as the author of their notes', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(server.url, token, 'Robin');
  const connection = await LiveConnection.join(guest, board);
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
  await connection.next('results');
  await aylin.request('DELETE', `/api/boards/${board}/guests/${await idOf(guest)}`);

  const { body } = await aylin.request('GET', `/api/boards/${board}/people`);

  expect(body).toMatchObject({
    people: [
      { name: 'Aylin Torun', label: null },
      { name: 'Robin', label: 'guest' },
    ],
  });
});

it('ZUG-06 AK6: with guests switched off should lead to the sign-in and admit accounts only', async () => {
  const own = await startServer();
  const [owner, member] = await Promise.all([own.signIn('aylin'), own.signIn('jonas')]);
  const board = await owner.createBoard();
  const { token } = await createLink(owner, board);
  await own.database.updateTable('organization').set({ allows_guests: false }).execute();

  const invitation = await look(new Client(own.url), token);

  const refused = await join(new Client(own.url), token);
  await acceptLink(member, token);
  const { status } = await member.request('GET', `/api/boards/${board}`);
  await own.close();
  expect(invitation).toMatchObject({ state: 'open', guests: 'sign_in_first' });
  expect([refused.status, codeOf(refused)]).toEqual([403, 'forbidden']);
  expect(status).toBe(200);
});

it('ZUG-06 AK6: with guests switched off should end the access of those who are there at once', async () => {
  const own = await startServer();
  const owner = await own.signIn('aylin');
  const board = await owner.createBoard();
  const { token } = await createLink(owner, board);
  const guest = await joinedGuest(own.url, token);
  const connection = await LiveConnection.join(guest, board);
  const { person } = await guest.get('/api/me', meSchema);
  const switchedOffAt = performance.now();

  await own.database.updateTable('organization').set({ allows_guests: false }).execute();

  const { reason } = await connection.next('bye');
  const delayMs = performance.now() - switchedOffAt;
  const { status } = await guest.request('GET', `/api/boards/${board}`);
  const right = await own.app.get(BoardAccess).rightFor(board, person.id);
  await own.close();
  expect([reason, status, right]).toEqual(['no_access', 401, 'none']);
  expect(delayMs).toBeLessThan(2_000);
});

it('ZUG-06 AK7: with a guest removed should end the access at once and take the same link again', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const guest = await joinedGuest(server.url, token);
  const id = await idOf(guest);

  const { status } = await aylin.request('DELETE', `/api/boards/${board}/guests/${id}`);

  const afterwards = await guest.request('GET', `/api/boards/${board}`);
  const again = await join(guest, token, 'Another name');
  expect([status, afterwards.status, again.status]).toEqual([204, 401, 200]);
  expect(await idOf(guest)).not.toBe(id);
  expect((await sharingOf(board)).people.map(({ person }) => person.name)).toEqual([
    'Another name',
  ]);
});

it('VWC-01 AK1: with a guest removed should record who has done it and who it was, but not the name', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board);
  const id = await idOf(await joinedGuest(server.url, token));
  await aylin.request('DELETE', `/api/boards/${board}/guests/${id}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'before', 'after'])
    .where('action', '=', 'board.guest_removed')
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    {
      ...{ actor_id: accountOf('aylin'), target_type: 'board' },
      ...{ before: { type: 'guest', id }, after: null },
    },
  ]);
});

it('ZUG-06 AK7: with the guest of another board should refuse to remove them', async () => {
  const [board, other] = await Promise.all([aylin.createBoard(), aylin.createBoard()]);
  const { token } = await createLink(aylin, other);
  const guest = await joinedGuest(server.url, token);

  const { status } = await aylin.request(
    'DELETE',
    `/api/boards/${board}/guests/${await idOf(guest)}`,
  );

  expect(status).toBe(404);
  expect((await guest.request('GET', `/api/boards/${other}`)).status).toBe(200);
});

it('ZUG-06 AK9: with a guest leaving the board should end the session', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guest = await joinedGuest(server.url, token);
  const copy = stranger();
  copy.cookie = guest.cookie;

  const { headers } = await guest.request('POST', '/auth/logout');

  expect((await copy.request('GET', '/api/me')).status).toBe(401);
  expect(headers.get('clear-site-data')).toBe('"cache"');
});

it('with a guest changing preferences should keep the others', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guest = await joinedGuest(server.url, token);
  await guest.request('PATCH', '/api/me/preferences', { body: { colorScheme: 'dark' } });

  const { preferences } = await guest.get('/api/me', meSchema);

  expect(preferences).toMatchObject({ colorScheme: 'dark', language: 'de', showOwnPointer: true });
});

it('ZFL-02 AK4: with a guest coming back should remember the last view of this guest only', async () => {
  const lastView = { center: { x: 120, y: -80 }, zoom: 0.5 };
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'view');
  const [guest, other] = [
    await joinedGuest(server.url, token),
    await joinedGuest(server.url, token),
  ];
  await guest.request('PUT', `/api/boards/${board}/visit`, { body: { view: lastView } });

  const [own, foreign] = await Promise.all(
    [guest, other].map((client) => client.get(`/api/boards/${board}`, boardDetailsSchema)),
  );

  expect([own?.view, foreign?.view]).toEqual([lastView, null]);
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
])('with the role of the running server should not let it %s', async (_case, statement) => {
  const application = connect(asApplication(server.databaseUrl));

  const attempt = sql.raw(statement).execute(application);

  await expect(attempt).rejects.toMatchObject({ code: '42501' });
  await application.destroy();
});
