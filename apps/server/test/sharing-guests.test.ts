import { randomUUID } from 'node:crypto';
import { boardDetailsSchema, meSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { knownPeople } from '../src/identity/people.ts';
import { newNote, transaction } from './support/changes.ts';
import { Client } from './support/client.ts';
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
import { accountOf, startServer } from './support/server.ts';
import {
  server,
  aylin,
  withOwnClock,
  sharingOf,
  look,
  stranger,
  idOf,
  setUp,
  reset,
  tearDown,
} from './support/sharing.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

// Guests

it.each([
  ['nobody is signed in, perhaps no longer', () => Promise.resolve(stranger())],
  ['a guest of another link has been', guestOfAnotherLink],
])(
  'ZUG-06: with a guest joining where %s should not keep them waiting until the browser has forgotten pictures',
  async (...[, find]) => {
    const { token } = await createLink(aylin, await aylin.createBoard());
    const visitor = await find();

    const { status, headers } = await join(visitor, token, 'Robin Falk');

    expect(status).toBe(200);
    expect(headers.get('clear-site-data')).toBeNull();
  },
);

async function guestOfAnotherLink(): Promise<Client> {
  const { token } = await createLink(aylin, await aylin.createBoard());
  return joinedGuest(server.url, token);
}

it('ZUG-06: with somebody signed in since the link was opened should keep their session', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const jonas = await server.signIn('jonas');
  const { person } = await jonas.get('/api/me', meSchema);

  const answer = await join(jonas, token, 'Robin Falk');

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect(answer.headers.get('set-cookie')).toBeNull();
  expect(await jonas.get('/api/me', meSchema)).toMatchObject({ person });
  expect(await look(jonas, token)).toMatchObject({ state: 'open', you: 'signed_in' });
});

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
])('ZUG-06 AK4: with a guest away for %s should answer %i', async (...[, away, status]) => {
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
  async (...[, ago, expected]) => {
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

  await guest.request('POST', '/auth/logout');

  expect((await copy.request('GET', '/api/me')).status).toBe(401);
});

it('with a guest changing preferences should keep the others', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guest = await joinedGuest(server.url, token);
  await guest.request('PATCH', '/api/me/preferences', { body: { colorScheme: 'dark' } });

  const { preferences } = await guest.get('/api/me', meSchema);

  expect(preferences).toMatchObject({ colorScheme: 'dark', language: 'de', showOwnPointer: true });
});

it('BAR-09 AK3: with a guest choosing larger text should keep it unreadable in the database', async () => {
  const { token } = await createLink(aylin, await aylin.createBoard());
  const guest = await joinedGuest(server.url, token);
  await guest.request('PATCH', '/api/me/preferences', { body: { largerText: true } });

  const { person, preferences } = await guest.get('/api/me', meSchema);

  const row = await server.database
    .selectFrom('guest')
    .select(['preferences', 'sealed'])
    .where('id', '=', person.id)
    .executeTakeFirstOrThrow();
  expect(preferences).toMatchObject({ largerText: true, language: 'de' });
  expect(row.preferences).toEqual({ language: 'de' });
  expect(row.sealed).not.toBeNull();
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
