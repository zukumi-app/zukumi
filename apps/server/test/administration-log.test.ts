import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { auditPageSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { newNote, newText, transaction } from './support/changes.ts';
import { createLink } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf } from './support/server.ts';
import {
  changeRole,
  changeSettings,
  eventsOf,
  jonas,
  mira,
  pathOf,
  prepareTests,
  server,
} from './administration-setup.ts';

prepareTests();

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
  const actor: Id = randomUUID();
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
