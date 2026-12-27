import { randomBytes, randomUUID } from 'node:crypto';
import {
  accountPageSchema,
  auditPageSchema,
  belongingsSchema,
  boardEventPageSchema,
  organizationSchema,
  type Id,
  type OrganizationPatch,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { demoId } from '../src/identity/demo-persons.ts';
import {
  confirmedOrder,
  offerDeletion,
  orderDeletion,
  resetDeletionOffer,
} from './support/account-deletion.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const hour = 60 * 60 * 1000;

let server: TestServer;
/** Owner of the organization. */
let mira: Client;
/** Administrator. */
let jonas: Client;
let aylin: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, jonas, aylin] = await Promise.all([
    server.signIn('mira'),
    server.signIn('jonas'),
    server.signIn('aylin'),
  ]);
});

afterEach(async () => {
  resetDeletionOffer();
  await server.close();
});

function pathOf(person: Person, rest = ''): string {
  return `/api/organization/accounts/${accountOf(person)}${rest}`;
}

async function rowOf(person: Person) {
  const { items } = await mira.get('/api/organization/accounts', accountPageSchema);
  return items.find((row) => row.person.id === accountOf(person));
}

function changeRole(client: Client, person: Person, role: string) {
  return client.request('PATCH', pathOf(person), { body: { role } });
}

interface SettingValue {
  readonly setting: string;
  readonly value: unknown;
}

async function eventsOf(action: string) {
  const { items } = await mira.get(`/api/organization/audit?action=${action}`, auditPageSchema);
  return items;
}

async function changeSettings(client: Client, patch: OrganizationPatch, version = 0) {
  return client.request('PATCH', '/api/organization', {
    headers: { 'if-match': `"${String(version)}"` },
    body: patch,
  });
}

// Who may

it.each([
  ['GET', '/api/organization'],
  ['GET', '/api/organization/accounts'],
  ['GET', '/api/organization/audit'],
  ['POST', '/api/organization/domains-check'],
  ['PATCH', `/api/organization/accounts/${accountOf('emil')}`],
  ['PUT', `/api/organization/accounts/${accountOf('emil')}/block`],
  ['DELETE', `/api/organization/accounts/${accountOf('emil')}/block`],
  ['POST', `/api/organization/accounts/${accountOf('emil')}/deletion`],
  ['DELETE', `/api/organization/accounts/${accountOf('emil')}/deletion`],
  ['GET', `/api/organization/accounts/${accountOf('emil')}/belongings`],
  ['POST', `/api/organization/accounts/${accountOf('emil')}/handover`],
])('VWC-01 AK4: with an ordinary member or a guest should refuse %s %s', async (method, path) => {
  const guest = await server.signIn('lotte');

  const answers = await Promise.all([aylin, guest].map((client) => client.request(method, path)));

  expect(answers.map(({ status }) => status)).toEqual([403, 403]);
});

it.each([
  ['make somebody an owner', 'PATCH', pathOf('aylin'), { role: 'owner' }],
  ['take the role from an owner', 'PATCH', pathOf('mira'), { role: 'member' }],
  ['block an owner', 'PUT', pathOf('mira', '/block'), undefined],
  ['delete an owner', 'POST', pathOf('mira', '/deletion'), { boardsUsedByOthers: 0 }],
])(
  'VWC-03 AK3: with an administrator should not let them %s',
  async (_case, method, path, body) => {
    // Switched off, the deletion would be refused to everybody.
    offerDeletion(true);

    const { status } = await jonas.request(method, path, { body });

    expect(status).toBe(403);
    expect(await rowOf('mira')).toMatchObject({ role: 'owner', state: 'active' });
  },
);

// Settings

it('VWC-02 AK1: with other settings should store them and record each one', async () => {
  const { status, body } = await changeSettings(mira, {
    name: 'Leihwerk',
    allowsGuests: false,
    retention: { trashDays: 7 },
  });

  const events = await eventsOf('organization.changed');
  expect(status).toBe(200);
  expect(organizationSchema.parse(body)).toMatchObject({
    name: 'Leihwerk',
    allowsGuests: false,
    longestLinkDays: 90,
    retention: { trashDays: 7, deletedObjectDays: 30 },
    version: 1,
  });
  expect(events.map(({ before, after }) => [before, after])).toEqual(
    expect.arrayContaining([
      [
        { setting: 'name', value: null },
        { setting: 'name', value: null },
      ],
      [
        { setting: 'allowsGuests', value: true },
        { setting: 'allowsGuests', value: false },
      ],
      [
        { setting: 'retention.trashDays', value: 30 },
        { setting: 'retention.trashDays', value: 7 },
      ],
    ]),
  );
  expect(events).toHaveLength(3);
});

it('VWC-01 AK1: with every setting changed should record each with its old and new value, but no free text', async () => {
  await changeSettings(mira, {
    name: 'Quarzgarten',
    defaultLanguage: 'de',
    allowedDomains: ['quarzgarten.example'],
    allowsGuests: false,
    longestLinkDays: 30,
    highestLinkRight: 'comment',
    retention: { trashDays: 7, deletedObjectDays: 14, automaticVersionDays: 21 },
    quotas: { boardObjects: 5_000, boardMegabytes: 100, organizationMegabytes: 1_024 },
  });

  const events = await eventsOf('organization.changed');

  const changes = (events as { before: SettingValue; after: SettingValue }[]).map(
    ({ before, after }) => [before.setting, before.value, after.value],
  );
  expect(changes.toSorted()).toEqual(
    [
      ['name', null, null],
      ['defaultLanguage', 'en', 'de'],
      ['allowedDomains', null, null],
      ['allowsGuests', true, false],
      ['longestLinkDays', 90, 30],
      ['highestLinkRight', 'edit', 'comment'],
      ['retention.trashDays', 30, 7],
      ['retention.deletedObjectDays', 30, 14],
      ['retention.automaticVersionDays', 30, 21],
      ['quotas.boardObjects', 20_000, 5_000],
      ['quotas.boardMegabytes', 500, 100],
      ['quotas.organizationMegabytes', 20_480, 1_024],
    ].toSorted(),
  );
  expect(new Set(events.map(({ actor }) => actor?.id))).toEqual(new Set([accountOf('mira')]));
});

it('with settings somebody else has changed meanwhile should refuse the change', async () => {
  await changeSettings(mira, { longestLinkDays: 30 });

  const { status } = await changeSettings(jonas, { longestLinkDays: 60 });

  const settings = await mira.get('/api/organization', organizationSchema);
  expect(status).toBe(412);
  expect(settings.longestLinkDays).toBe(30);
});

it('with the values that apply already should record nothing', async () => {
  const { body } = await changeSettings(mira, { longestLinkDays: 90, allowedDomains: [] });

  expect(organizationSchema.parse(body).version).toBe(0);
  expect(await eventsOf('organization.changed')).toEqual([]);
});

it.each([
  ['whether guests are allowed', { allowsGuests: false }, 1],
  ['what links may allow', { highestLinkRight: 'view' }, 1],
  ['how long links last', { longestLinkDays: 30 }, 0],
] as const)(
  'VWC-02 AK2: with a change of %s should let boards with links check the rights again',
  async (_case, patch, expected) => {
    const [linked, other] = [await aylin.createBoard(), await aylin.createBoard()];
    await server.database
      .insertInto('share_link')
      .values({
        id: randomUUID(),
        board_id: linked,
        token_hash: randomBytes(32),
        access_right: 'edit',
        created_by: accountOf('aylin'),
        created_at: new Date(),
        expires_at: new Date(Date.now() + hour),
      })
      .execute();
    const before = await accessVersions(linked, other);

    await changeSettings(mira, patch);

    const after = await accessVersions(linked, other);
    expect(after.map((version, index) => version - (before[index] ?? 0))).toEqual([expected, 0]);
  },
);

it('VWC-02 AK2: with guests no longer allowed should close their open boards within five seconds', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  const connection = await LiveConnection.join(await joinedGuest(server.url, token), board);
  const changedAt = performance.now();

  await changeSettings(mira, { allowsGuests: false });

  const { reason } = await connection.next('bye');
  expect(reason).toBe('no_access');
  expect(performance.now() - changedAt).toBeLessThan(5_000);
});

it('VWC-02 AK2: with a lower right for links should lower it on open boards within five seconds', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  const connection = await LiveConnection.join(await joinedGuest(server.url, token), board);
  const changedAt = performance.now();

  await changeSettings(mira, { highestLinkRight: 'view' });

  const { right } = await connection.next('access');
  connection.socket.terminate();
  expect(right).toBe('view');
  expect(performance.now() - changedAt).toBeLessThan(5_000);
});

async function accessVersions(...boards: Id[]): Promise<number[]> {
  const rows = await server.database
    .selectFrom('board')
    .select(['id', 'access_version'])
    .where('id', 'in', boards)
    .execute();
  return boards.map((board) => rows.find(({ id }) => id === board)?.access_version ?? 0);
}

it.each([
  ['a longer period for the trash', { retention: { trashDays: 31 } }],
  ['a longer period for deleted objects', { retention: { deletedObjectDays: 31 } }],
  ['a longer period for versions', { retention: { automaticVersionDays: 31 } }],
  ['a longer life of links than allowed', { longestLinkDays: 91 }],
  ['a higher right for links than allowed', { highestLinkRight: 'full' }],
  ['more space than allowed', { quotas: { boardMegabytes: 501 } }],
  ['something that is no domain', { allowedDomains: ['*'] }],
  ['the period of the audit log', { retention: { auditDays: 1 } }],
])('VWC-05 AK2: with %s should refuse it', async (_case, patch) => {
  const { status } = await changeSettings(mira, patch as OrganizationPatch);

  expect(status).toBe(400);
});

// Roles

it('with another role should apply it at once and record it', async () => {
  const { status } = await changeRole(jonas, 'aylin', 'admin');

  const { status: afterwards } = await aylin.request('GET', '/api/organization');
  const [event] = await eventsOf('account.role_changed');
  expect([status, afterwards]).toEqual([204, 200]);
  expect(event).toMatchObject({
    actor: { person: { name: 'Jonas Perlich' } },
    target: { id: accountOf('aylin'), person: { name: 'Aylin Torun' } },
    before: 'member',
    after: 'admin',
  });
});

it('VWC-03 AK3: with the last owner giving up the role should refuse it', async () => {
  const { status, body } = await changeRole(mira, 'mira', 'member');

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'last_owner' });
});

it('VWC-03 AK3: with two last owners giving up the role together should keep one', async () => {
  await changeRole(mira, 'jonas', 'owner');

  const results = await Promise.all([
    changeRole(mira, 'mira', 'member'),
    changeRole(jonas, 'jonas', 'member'),
  ]);

  expect(results.map(({ status }) => status).toSorted()).toEqual([204, 409]);
});

it('with the role of a guest should lower the right on open boards', async () => {
  const board = demoId('board/en');
  await mira.share(board, accountOf('aylin'), 'full');
  await changeRole(mira, 'aylin', 'guest');

  const { body } = await aylin.request('GET', `/api/boards/${board}`);

  expect(body).toMatchObject({ right: 'edit' });
});

// Blocking

it('VWC-03 AK1, ZUG-03 AK1: with a blocked account should end its sessions and open boards', async () => {
  const connection = await LiveConnection.join(aylin, demoId('board/en'));

  const { status } = await jonas.request('PUT', pathOf('aylin', '/block'));

  await connection.closed;
  expect(status).toBe(204);
  expect((await aylin.request('GET', '/api/me')).status).toBe(401);
  expect(await rowOf('aylin')).toMatchObject({ state: 'blocked', deletionAt: null });
  expect(await eventsOf('account.blocked')).toHaveLength(1);
});

it.each([
  ['11 months', false],
  ['12 months 1 day', true],
])(
  'VWC-05 AK1: with an account blocked for %s should ask for a decision: %s',
  async (age, isLong) => {
    await sql`
    update account set blocked_at = now() - ${age}::interval where id = ${accountOf('aylin')}::uuid
  `.execute(server.database);

    expect(await rowOf('aylin')).toMatchObject({ state: 'blocked', isBlockedForLong: isLong });
    expect(await rowOf('jonas')).toMatchObject({ state: 'active', isBlockedForLong: false });
  },
);

it('VWC-03 AK1: with a blocked account should not let the person sign in again', async () => {
  await mira.request('PUT', pathOf('aylin', '/block'));

  await aylin.request('POST', '/auth/demo', { body: { person: 'aylin' } });

  expect((await aylin.request('GET', '/api/me')).status).toBe(401);
});

it('with the block lifted should let the person sign in again', async () => {
  await mira.request('PUT', pathOf('aylin', '/block'));

  const { status } = await mira.request('DELETE', pathOf('aylin', '/block'));

  const again = await server.signIn('aylin');
  expect(status).toBe(204);
  expect((await again.request('GET', '/api/me')).status).toBe(200);
});

it.each(['/block', '/deletion'])('with the own account should refuse %s', async (rest) => {
  const order = { method: 'POST', body: { boardsUsedByOthers: 0 } };
  const { method, body } = rest === '/block' ? { method: 'PUT', body: undefined } : order;

  const { status } = await mira.request(method, pathOf('mira', rest), { body });

  expect(status).toBe(400);
});

// Deletion

it('VWC-04 AK3: with an ordered deletion should block at once and name the time', async () => {
  offerDeletion(true);
  const orderedAt = Date.now();

  const { status, body } = await orderDeletion(mira, accountOf('aylin'));

  const { deletionAt } = body as { deletionAt: string };
  const delay = new Date(deletionAt).getTime() - orderedAt;
  expect(status).toBe(200);
  expect(delay).toBeGreaterThanOrEqual(24 * hour);
  expect(delay).toBeLessThan(24 * hour + 10_000);
  expect((await aylin.request('GET', '/api/me')).status).toBe(401);
  expect(await rowOf('aylin')).toMatchObject({ state: 'deleting', deletionAt });
});

it('with a deletion ordered twice should keep the first time', async () => {
  offerDeletion(true);
  const first = await orderDeletion(mira, accountOf('aylin'));
  server.advanceTime(hour);

  const second = await orderDeletion(mira, accountOf('aylin'));

  expect(second.body).toEqual(first.body);
  expect(await eventsOf('account.deletion_ordered')).toHaveLength(1);
});

it('VWC-04 AK3: with a deletion taken back in time should keep the account blocked', async () => {
  offerDeletion(true);
  await orderDeletion(mira, accountOf('aylin'));

  const { status } = await mira.request('DELETE', pathOf('aylin', '/deletion'));

  expect(status).toBe(204);
  expect(await rowOf('aylin')).toMatchObject({ state: 'blocked', deletionAt: null });
});

it('VWC-04 AK3: with the time reached but the account still there should take the deletion back', async () => {
  offerDeletion(true);
  await orderDeletion(mira, accountOf('aylin'));
  server.advanceTime(24 * hour);
  const later = await server.signIn('mira');

  const { status } = await later.request('DELETE', pathOf('aylin', '/deletion'));

  expect(status).toBe(204);
  const { items } = await later.get('/api/organization/accounts', accountPageSchema);
  expect(items.find(({ person }) => person.id === accountOf('aylin'))).toMatchObject({
    state: 'blocked',
    deletionAt: null,
  });
});

it('VWC-03 AK3: with two last owners deleting each other at the same time should keep one', async () => {
  offerDeletion(true);
  await changeRole(mira, 'jonas', 'owner');

  const [ofJonas, ofMira] = [
    await confirmedOrder(mira, accountOf('jonas')),
    await confirmedOrder(jonas, accountOf('mira')),
  ];

  const results = await Promise.all([
    mira.request('POST', pathOf('jonas', '/deletion'), { body: ofJonas }),
    jonas.request('POST', pathOf('mira', '/deletion'), { body: ofMira }),
  ]);

  const { rows } = await sql<{ owners: number }>`
    select count(*)::int as owners from account where role = 'owner' and blocked_at is null
  `.execute(server.database);
  expect(results.filter(({ status }) => status === 200)).toHaveLength(1);
  expect(rows).toEqual([{ owners: 1 }]);
});

it('VWC-04 AK4: with boards others use should delete them only if exactly their number is confirmed', async () => {
  offerDeletion(true);
  const [shared, forGuests] = [await aylin.createBoard(), await aylin.createBoard()];
  await aylin.createBoard('Only mine');
  await aylin.share(shared, accountOf('emil'), 'view');
  await createLink(aylin, forGuests);
  // Others could still bring it back.
  await aylin.request('POST', `/api/boards/${forGuests}/trash`);
  const path = pathOf('aylin', '/deletion');

  const answers = [
    await mira.request('POST', path, { body: { boardsUsedByOthers: 0 } }),
    await mira.request('POST', path, { body: { boardsUsedByOthers: 1 } }),
  ];

  const [refused] = answers;
  expect(answers.map(({ status }) => status)).toEqual([409, 409]);
  expect(refused?.body).toMatchObject({ code: 'belongings_changed' });
  expect(await rowOf('aylin')).toMatchObject({ state: 'active', deletionAt: null });
  expect(await confirmedOrder(mira, accountOf('aylin'))).toEqual({ boardsUsedByOthers: 2 });
  expect((await orderDeletion(mira, accountOf('aylin'))).status).toBe(200);
});

it('VWC-04 AK4: with a board shared after the confirmation should ask again', async () => {
  offerDeletion(true);
  const board = await aylin.createBoard();
  const body = await confirmedOrder(mira, accountOf('aylin'));
  await aylin.share(board, accountOf('emil'), 'edit');

  const answer = await mira.request('POST', pathOf('aylin', '/deletion'), { body });

  expect(answer).toMatchObject({ status: 409, body: { code: 'belongings_changed' } });
});

it('VWC-04 AK3: with nothing that deletes accounts should refuse the order and leave the account', async () => {
  offerDeletion(false);

  const { status } = await orderDeletion(mira, accountOf('aylin'));

  expect(status).toBe(403);
  expect(await rowOf('aylin')).toMatchObject({ state: 'active', deletionAt: null });
  expect(await eventsOf('account.deletion_ordered')).toEqual([]);
});

it('VWC-04 AK3: with an open order from before should take it back even after its time', async () => {
  offerDeletion(true);
  await orderDeletion(mira, accountOf('aylin'));
  offerDeletion(false);
  server.advanceTime(48 * hour);
  const later = await server.signIn('mira');

  const { status } = await later.request('DELETE', pathOf('aylin', '/deletion'));

  const row = await server.database
    .selectFrom('account')
    .select(['deletion_at', 'blocked_at'])
    .where('id', '=', accountOf('aylin'))
    .executeTakeFirstOrThrow();
  expect(status).toBe(204);
  expect(row).toEqual({ deletion_at: null, blocked_at: expect.any(Date) as Date });
});

// Handing over

it('VWC-04 AK4: with somebody kept out of a board should neither offer it to them nor hand it over', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'edit');
  await sql`
    update board_access set access_right = 'none'
    where board_id = ${board} and account_id = ${accountOf('emil')}
  `.execute(server.database);
  await mira.request('PUT', pathOf('aylin', '/block'));

  const { body } = await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board, to: accountOf('emil') },
  });

  const { sharedBoards } = await mira.get(pathOf('aylin', '/belongings'), belongingsSchema);
  const { owner_id: owner } = await server.database
    .selectFrom('board')
    .select('owner_id')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  expect(body).toMatchObject({ code: 'invalid_request' });
  expect(sharedBoards).toEqual([]);
  expect(owner).toBe(accountOf('aylin'));
});

it('VWC-04 AK4: with personal boards should name who could take them, but not the boards', async () => {
  const [shared] = [await aylin.createBoard('Secret plans'), await aylin.createBoard('Diary')];
  await aylin.share(shared, accountOf('emil'), 'view');
  await aylin.share(shared, accountOf('lotte'), 'edit');

  await sql`update board set last_used_month = '2026-11-01'`.execute(server.database);
  const { body } = await mira.request('GET', pathOf('aylin', '/belongings'));

  expect(belongingsSchema.parse(body)).toEqual({
    teams: [],
    personalBoards: 2,
    sharedBoards: [
      {
        board: shared,
        people: [
          { id: accountOf('emil'), name: 'Emil Brandstetter', color: 'indigo', label: null },
        ],
        lastUsedMonth: '2026-11',
      },
    ],
    boardsUsedByOthers: 1,
    linksOnOtherBoards: 0,
  });
  expect(JSON.stringify(body)).not.toMatch(/Secret|Diary/);
});

it('SVE-08 AK1: with a board handed over should tell the new owner so in its history', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'view');
  server.advanceTime(1);
  await mira.request('PUT', pathOf('aylin', '/block'));

  await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board, to: accountOf('emil') },
  });

  const emil = await server.signIn('emil');
  const { items } = await emil.get(`/api/boards/${board}/events`, boardEventPageSchema);
  expect(items[0]).toMatchObject({
    by: { id: accountOf('mira') },
    person: { id: accountOf('emil') },
    happening: { kind: 'access_changed', right: 'full' },
  });
});

it('VWC-04 AK4: with a board handed over should make the other person the owner', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'view');
  await mira.request('PUT', pathOf('aylin', '/block'));

  const { status } = await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board, to: accountOf('emil') },
  });

  const emil = await server.signIn('emil');
  const { body } = await emil.request('GET', `/api/boards/${board}`);
  expect(status).toBe(204);
  expect(body).toMatchObject({ right: 'full', place: { owner: { id: accountOf('emil') } } });
  expect(await eventsOf('board.owner_changed')).toMatchObject([{ target: { id: board } }]);
});

it('VWC-01 AK2: with a board handed over should record the former and the new owner by id only', async () => {
  const board = await aylin.createBoard('Quarzgarten');
  await aylin.share(board, accountOf('emil'), 'view');
  await mira.request('PUT', pathOf('aylin', '/block'));
  await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board, to: accountOf('emil') },
  });

  const [event] = await eventsOf('board.owner_changed');

  const stored = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_id', 'before', 'after'])
    .where('action', '=', 'board.owner_changed')
    .execute();
  expect(stored).toEqual([
    {
      ...{ actor_id: accountOf('mira'), target_id: board },
      before: { type: 'account', id: accountOf('aylin') },
      after: { type: 'account', id: accountOf('emil') },
    },
  ]);
  expect(event).toMatchObject({
    ...{ before: null, after: null },
    from: { type: 'account', id: accountOf('aylin'), person: { name: 'Aylin Torun' } },
    to: { type: 'account', id: accountOf('emil'), person: { id: accountOf('emil') } },
  });
});

it.each([
  ['an account that is not blocked', false, 'emil', 400],
  ['somebody who has no access', true, 'jonas', 400],
] as const)('with %s should not hand a board over', async (_case, isBlocked, to, expected) => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'view');
  if (isBlocked) await mira.request('PUT', pathOf('aylin', '/block'));

  const { status } = await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board, to: accountOf(to) },
  });

  expect(status).toBe(expected);
});

it('with a board of somebody else should not hand it over', async () => {
  await mira.request('PUT', pathOf('aylin', '/block'));

  const { status } = await mira.request('POST', pathOf('aylin', '/handover'), {
    body: { board: demoId('board/en'), to: accountOf('emil') },
  });

  expect(status).toBe(404);
});

// Audit log

it('VWC-01 AK4: with every look into the log should record it, further pages too', async () => {
  await server.database
    .insertInto('audit_event')
    .values(
      Array.from({ length: 101 }, (_, index) => ({
        id: randomUUID(),
        happened_at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        actor_id: accountOf('mira'),
        action: 'link.created' as const,
        target_type: 'link' as const,
        target_id: randomUUID(),
      })),
    )
    .execute();
  const path = '/api/organization/audit?action=link.created';
  const first = await jonas.get(path, auditPageSchema);

  const second = await jonas.get(`${path}&cursor=${first.next ?? ''}`, auditPageSchema);

  const reads = await eventsOf('audit_log.read');
  expect([first.items.length, second.items.length, second.next]).toEqual([100, 1, null]);
  expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(101);
  expect(reads.map(({ actor }) => actor?.id)).toEqual([accountOf('jonas'), accountOf('jonas')]);
});

it('VWC-01 AK2, SPR-04 AK3: with changes to people, teams, boards and settings should note the time, but no name and no content', async () => {
  const names = ['Quarzgarten', 'Zwirbelkranz', 'Leihwerk Nord', 'Mondlampe'];
  const [team = '', boardName = '', organization = '', text = ''] = names;
  await server.database
    .updateTable('account')
    .set({ email: 'jonas@example.org' })
    .where('id', '=', accountOf('jonas'))
    .execute();
  const startedAt = Date.now();
  await mira.request('POST', '/api/teams', { body: { name: team, color: 'ocean', sign: 'leaf' } });
  const board = await mira.createBoard(boardName);
  const live = await LiveConnection.join(mira, board);
  const note = randomUUID();
  live.send({
    type: 'transactions',
    transactions: [transaction(newNote(note), newText(note, text))],
  });
  await live.next('results');
  live.socket.terminate();
  await mira.share(board, accountOf('jonas'), 'edit');
  const { token } = await createLink(mira, board);
  await changeSettings(mira, { name: organization });
  await changeRole(mira, 'aylin', 'admin');
  await mira.request('PUT', pathOf('emil', '/block'));

  const { items } = await mira.get('/api/organization/audit', auditPageSchema);

  const stored = JSON.stringify(
    await server.database.selectFrom('audit_event').selectAll().execute(),
  );
  const people = await server.database.selectFrom('account').select('display_name').execute();
  const secrets = [...names, ...people.map((each) => each.display_name), token, '@example.org'];
  expect(items.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      'team.created',
      'board.access_changed',
      'link.created',
      'organization.changed',
      'account.role_changed',
      'account.blocked',
    ]),
  );
  // Whoever acts here had signed in before.
  const times = items.filter(({ action }) => action !== 'sign_in').map(({ at }) => Date.parse(at));
  expect(times.filter((time) => time < startedAt || time > Date.now())).toEqual([]);
  expect(secrets.filter((secret) => stored.includes(secret))).toEqual([]);
});

it('VWC-01 AK5: with a member signing in and working on a board should record nothing about it', async () => {
  const member = await server.signIn('aylin');
  const board = await member.createBoard();
  const connection = await LiveConnection.join(member, board);
  connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });
  await connection.next('results');
  connection.socket.close();
  await connection.closed;

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id'])
    .where((where) =>
      where.or([
        where('actor_id', '=', accountOf('aylin')),
        where('target_id', 'in', [accountOf('aylin'), board]),
      ]),
    )
    .execute();

  expect(events).toEqual([]);
});

it.each([
  ['project.deleted', 'project.access_changed'],
  ['board.version_deleted', 'board.objects_erased'],
  ['board.guest_removed', 'board.access_changed'],
  ['board.export_changed', 'board.default_changed'],
  ['template.deleted', 'board.objects_erased'],
  ['team.rights_removed', 'team.member_changed'],
] as const)(
  'VWC-01 AK1, ZUS-06 AK1: with "%s" in the log should also give tabs of an older version an action they know',
  async (action, known) => {
    const gone = { type: 'version', id: randomUUID() } as const;
    await server.database
      .insertInto('audit_event')
      .values({
        ...{ id: randomUUID(), happened_at: new Date(), actor_id: accountOf('mira'), action },
        ...{ target_type: 'board', target_id: randomUUID(), before: JSON.stringify(gone) },
      })
      .execute();

    const events = await eventsOf(action);

    expect(events).toMatchObject([
      { action: known, exactAction: action, before: null, from: { ...gone, person: null } },
    ]);
  },
);

it('VWC-01 AK2: with a person who is gone should show that somebody was there', async () => {
  const actor = randomUUID() as Id;
  await server.database
    .insertInto('audit_event')
    .values({
      id: randomUUID(),
      happened_at: new Date(),
      actor_id: actor,
      action: 'team.created',
      target_type: 'team',
      target_id: null,
    })
    .execute();

  const [event] = await eventsOf('team.created');

  expect(event?.actor).toEqual({ id: actor, person: null });
});
