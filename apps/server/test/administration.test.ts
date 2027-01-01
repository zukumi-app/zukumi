import { randomBytes, randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { currentOrganizationSchema, organizationSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { demoId } from '../src/identity/demo-persons.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { byText } from './by-text.ts';
import { LiveConnection } from './support/live.ts';
import { meetAtLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  changeRole,
  changeSettings,
  eventsOf,
  hour,
  jonas,
  meOf,
  mira,
  pathOf,
  prepareTests,
  rowOf,
  server,
} from './administration-setup.ts';

prepareTests();

const settingSchema = z.object({ setting: z.string(), value: z.unknown() });

const settingChangesSchema = z.array(z.object({ before: settingSchema, after: settingSchema }));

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

  const changes = settingChangesSchema
    .parse(events)
    .map(({ before, after }) => [before.setting, before.value, after.value]);
  expect(changes.toSorted(byText)).toEqual(
    [
      ['name', null, null],
      ['defaultLanguage', 'en', 'de'],
      ['allowedDomains', null, null],
      ['allowsGuests', true, false],
      ['longestLinkDays', 365, 30],
      ['highestLinkRight', 'edit', 'comment'],
      ['retention.trashDays', 30, 7],
      ['retention.deletedObjectDays', 30, 14],
      ['retention.automaticVersionDays', 30, 21],
      ['quotas.boardObjects', 20_000, 5_000],
      ['quotas.boardMegabytes', 500, 100],
      ['quotas.organizationMegabytes', 20_480, 1_024],
    ].toSorted(byText),
  );
  expect(new Set(events.map(({ actor }) => actor?.id))).toEqual(new Set([accountOf('mira')]));
});

it.each([
  ['a tab that understands every validity of links', '?linkDays=365', 365],
  ['a tab of 0.1, which refuses more than 90 days,', '', 90],
  ['a tab that says something odd', '?linkDays=many', 90],
])('ZUG-04: with %s should name what it understands', async (_case, query, expected) => {
  const { body } = await mira.request('GET', `/api/organization${query}`);

  expect(currentOrganizationSchema.parse(body).longestLinkDays).toBe(expected);
});

it.each([
  ['a tab that knows the choice about pointers', '?linkDays=365&pointers=1', { allows: false }],
  ['a tab of 0.2.0, which refuses what it does not know,', '?linkDays=365', { allows: undefined }],
])('with %s should name that choice only if it is known', async (_case, query, expected) => {
  await changeSettings(mira, { allowsHidingPointer: false });

  const { body } = await mira.request('GET', `/api/organization${query}`);

  const { allowsHidingPointer } = z
    .object({ allowsHidingPointer: z.boolean().optional() })
    .parse(body);
  expect({ allows: allowsHidingPointer }).toEqual(expected);
});

it('VWC-01 AK1: with hidden pointers no longer allowed should record it apart from what older tabs know', async () => {
  await changeSettings(mira, { allowsHidingPointer: false });

  const events = await eventsOf('organization.changed');

  expect(events).toMatchObject([
    {
      actor: { id: accountOf('mira') },
      before: null,
      after: null,
      laterSetting: { setting: 'allowsHidingPointer', before: true, after: false },
    },
  ]);
});

it('ZUS-02 AK5: with hidden pointers no longer allowed should tell everybody, guests too, and keep their choice', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'view');
  const guest = await joinedGuest(server.url, token);
  await aylin.request('PATCH', '/api/me/preferences', { body: { showOwnPointer: false } });
  const [before] = await meOf(aylin);

  await changeSettings(mira, { allowsHidingPointer: false });

  const during = await meOf(aylin, guest);
  await changeSettings(mira, { allowsHidingPointer: true }, 1);
  const [after] = await meOf(aylin);
  expect(before).toMatchObject({ mayHidePointer: true });
  expect(during.map(({ mayHidePointer }) => mayHidePointer)).toEqual([false, false]);
  expect(during[0]?.preferences.showOwnPointer).toBe(false);
  expect(after).toMatchObject({ mayHidePointer: true, preferences: { showOwnPointer: false } });
});

it('with a setting changed should tell open boards within five seconds', async () => {
  const board = await aylin.createBoard();
  const connection = await LiveConnection.join(aylin, board);
  const changedAt = performance.now();

  await changeSettings(mira, { allowsHidingPointer: false });

  const { area } = await connection.next('changed');
  connection.socket.terminate();
  expect(area).toBe('board');
  expect(performance.now() - changedAt).toBeLessThan(5_000);
});

it('with settings somebody else has changed meanwhile should refuse the change', async () => {
  await changeSettings(mira, { longestLinkDays: 30 });

  const { status } = await changeSettings(jonas, { longestLinkDays: 60 });

  const settings = await mira.get('/api/organization', organizationSchema);
  expect(status).toBe(412);
  expect(settings.longestLinkDays).toBe(30);
});

it('with the values that apply already should record nothing', async () => {
  const { body } = await changeSettings(mira, { longestLinkDays: 365, allowedDomains: [] });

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
  ['a longer life of links than allowed', { longestLinkDays: 366 }],
  ['a higher right for links than allowed', { highestLinkRight: 'full' }],
  ['more space than allowed', { quotas: { boardMegabytes: 501 } }],
  ['something that is no domain', { allowedDomains: ['*'] }],
  ['the period of the audit log', { retention: { auditDays: 1 } }],
])('VWC-05 AK2: with %s should refuse it', async (_case, patch) => {
  const { status } = await changeSettings(mira, patch);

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

  expect(results.map(({ status }) => status).toSorted(byText)).toEqual([204, 409]);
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

it.each([
  ['signing in first', false],
  ['blocking first', true],
])(
  'VWC-03 AK1: with %s at the same moment should leave no session for later',
  async (_case, isBlockedFirst) => {
    await holdSessions();
    const signIn = () => aylin.request('POST', '/auth/demo', { body: { person: 'aylin' } });
    const block = () => mira.request('PUT', pathOf('aylin', '/block'));
    const [first, second] = isBlockedFirst ? [block, signIn] : [signIn, block];

    await meetAtLock(
      server.database,
      (transaction) => sql`select pg_advisory_xact_lock(1)`.execute(transaction),
      first,
      second,
    );

    await mira.request('DELETE', pathOf('aylin', '/block'));
    expect((await aylin.request('GET', '/api/me')).status).toBe(401);
  },
);

/** Lets every change of the sessions wait for a lock the test can hold. */
async function holdSessions(): Promise<void> {
  await sql`
    create function wait_for_test() returns trigger language plpgsql as $$
    begin
      perform pg_advisory_xact_lock(1);
      return null;
    end $$
  `.execute(server.database);
  await sql`
    create trigger wait_for_test before insert or delete on session
    for each statement execute function wait_for_test()
  `.execute(server.database);
}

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
