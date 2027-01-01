import type { Id } from '@zukumi/model';
import { accountPageSchema, belongingsSchema, boardEventPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { demoId } from '../src/identity/demo-persons.ts';
import { confirmedOrder, orderDeletion } from './support/account-deletion.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  changeRole,
  eventsOf,
  hour,
  jonas,
  mira,
  pathOf,
  prepareTests,
  rowOf,
  server,
} from './administration-setup.ts';

prepareTests();

const shareWithEmil = (board: Id) =>
  aylin.request('PUT', `/api/boards/${board}/access/${accountOf('emil')}`, {
    body: { right: 'edit' },
  });

// Deletion

it('VWC-04 AK3: with an ordered deletion should block at once and name the time', async () => {
  const orderedAt = Date.now();

  const { status, body } = await orderDeletion(mira, accountOf('aylin'));

  const { deletionAt } = z.object({ deletionAt: z.string() }).parse(body);
  const delay = new Date(deletionAt).getTime() - orderedAt;
  expect(status).toBe(200);
  expect(delay).toBeGreaterThanOrEqual(24 * hour);
  expect(delay).toBeLessThan(24 * hour + 10_000);
  expect((await aylin.request('GET', '/api/me')).status).toBe(401);
  expect(await rowOf('aylin')).toMatchObject({ state: 'deleting', deletionAt });
});

it('with a deletion ordered twice should keep the first time', async () => {
  const first = await orderDeletion(mira, accountOf('aylin'));
  server.advanceTime(hour);

  const second = await orderDeletion(mira, accountOf('aylin'));

  expect(second.body).toEqual(first.body);
  expect(await eventsOf('account.deletion_ordered')).toHaveLength(1);
});

it('VWC-04 AK3: with a deletion taken back in time should keep the account blocked', async () => {
  await orderDeletion(mira, accountOf('aylin'));

  const { status } = await mira.request('DELETE', pathOf('aylin', '/deletion'));

  expect(status).toBe(204);
  expect(await rowOf('aylin')).toMatchObject({ state: 'blocked', deletionAt: null });
});

it('VWC-04 AK3: with the time reached but the account still there should take the deletion back', async () => {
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

it('VWC-04 AK4: with a link nobody has used in time should no longer count its board as used by others', async () => {
  const [unused, used] = [await aylin.createBoard(), await aylin.createBoard()];
  await createLink(aylin, unused);
  const { token } = await createLink(aylin, used);
  await joinedGuest(server.url, token);
  const before = await confirmedOrder(mira, accountOf('aylin'));

  server.advanceTime(73 * hour);
  const later = await server.signIn('mira');

  expect(before).toEqual({ boardsUsedByOthers: 2 });
  expect(await confirmedOrder(later, accountOf('aylin'))).toEqual({ boardsUsedByOthers: 1 });
});

it('VWC-04 AK4: with a board shared after the confirmation should ask again', async () => {
  const board = await aylin.createBoard();
  const body = await confirmedOrder(mira, accountOf('aylin'));
  await aylin.share(board, accountOf('emil'), 'edit');

  const answer = await mira.request('POST', pathOf('aylin', '/deletion'), { body });

  expect(answer).toMatchObject({ status: 409, body: { code: 'belongings_changed' } });
});

it('VWC-04 AK4: with a board being shared during the confirmation should ask again', async () => {
  const board = await aylin.createBoard();
  const body = await confirmedOrder(mira, accountOf('aylin'));

  const [shared, ordered] = await queueBehindLock(server.database, board, [
    () => shareWithEmil(board),
    () => mira.request('POST', pathOf('aylin', '/deletion'), { body }),
  ]);

  expect(shared?.status).toBe(204);
  expect(ordered).toMatchObject({ status: 409, body: { code: 'belongings_changed' } });
  expect(await rowOf('aylin')).toMatchObject({ state: 'active', deletionAt: null });
});

it('VWC-04 AK4: with the deletion ordered first should refuse to share a board', async () => {
  const board = await aylin.createBoard();
  const body = await confirmedOrder(mira, accountOf('aylin'));

  const [ordered, shared] = await queueBehindLock(server.database, board, [
    () => mira.request('POST', pathOf('aylin', '/deletion'), { body }),
    () => shareWithEmil(board),
  ]);

  expect([ordered?.status, shared?.status]).toEqual([200, 404]);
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
