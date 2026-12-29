import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { retentionRules } from '../src/keeper/retention-rules.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { asApplication } from './database.ts';
import {
  asKeeper,
  countRows,
  demoBoard,
  removeText,
  tablesWith,
  takeSnapshot,
} from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const dayMs = 24 * 60 * 60_000;
let databaseUrl: string;
let owner: Database;
let keeper: Database;

beforeEach(async () => {
  databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  keeper = connect(asKeeper(databaseUrl));
});

afterEach(async () => {
  await Promise.all([owner.destroy(), keeper.destroy()]);
});

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * dayMs);
}

async function addSessions(count: number, expiresAt: Date): Promise<void> {
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    select sha256(gen_random_uuid()::text::bytea), ${accountOf('mira')}::uuid, now(), ${expiresAt}
    from generate_series(1, ${count})
  `.execute(owner);
}

async function addAuditEvent(action: string, age: string): Promise<void> {
  await sql`
    insert into audit_event (id, happened_at, action, target_type)
    values (gen_random_uuid(), now() - ${age}::interval, ${action}, 'account')
  `.execute(owner);
}

it('VWC-05 AK1: with ended sessions should delete them and keep the others', async () => {
  const now = new Date();
  await addSessions(1, now);
  await addSessions(1, new Date(now.getTime() + 1));

  const result = await runRetentionIfDue(keeper, now);

  expect(result?.counts['sessions']).toBe(1);
  expect(await countRows(owner, 'session')).toBe(1);
});

it('VWC-05 AK1: with many sessions that end at the same moment should delete no more than one portion', async () => {
  const now = new Date();
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    select sha256(gen_random_uuid()::text::bytea), id, now(), ${now}
    from account where id in (${accountOf('mira')}, ${accountOf('jonas')}, ${accountOf('aylin')})
  `.execute(owner);
  const rule = retentionRules.find(({ name }) => name === 'sessions');

  const deleted = [await rule?.deleteSome(keeper, now, 2), await rule?.deleteSome(keeper, now, 2)];

  expect(deleted).toEqual([2, 1]);
});

it('VWC-05 AK1: with more rows than one portion should delete all of them', async () => {
  await addSessions(2500, daysFromNow(-1));

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['sessions']).toBe(2500);
  expect(await countRows(owner, 'session')).toBe(0);
});

it('VWC-05 AK1: with entries older than seven days should delete them and keep the board', async () => {
  await takeSnapshot(owner, demoBoard);
  const before = await loadBoard(owner, demoBoard);

  await runRetentionIfDue(keeper, daysFromNow(7.01));

  const { rows } = await sql`
    select from board_entry where board_id = ${demoBoard}::uuid
  `.execute(owner);
  expect(rows).toHaveLength(0);
  expect((await loadBoard(owner, demoBoard))?.state).toEqual(before?.state);
});

it('VWC-05 AK1: with entries just under seven days old should keep them', async () => {
  await takeSnapshot(owner, demoBoard);
  const before = await countRows(owner, 'board_entry');

  const result = await runRetentionIfDue(keeper, daysFromNow(6.99));

  expect(result?.counts['entries']).toBe(0);
  expect(await countRows(owner, 'board_entry')).toBe(before);
});

it('VWC-05 AK1: with old entries that no snapshot contains should keep them', async () => {
  const before = await countRows(owner, 'board_entry');

  const result = await runRetentionIfDue(keeper, daysFromNow(30));

  expect(before).toBeGreaterThan(0);
  expect(result?.counts['entries']).toBe(0);
  expect(await countRows(owner, 'board_entry')).toBe(before);
});

it.each([
  [90.01, 0],
  [89.99, 1],
])('VWC-05 AK1: with a visit %d days ago should leave %d', async (days, left) => {
  await owner
    .insertInto('board_visit')
    .values({
      account_id: accountOf('jonas'),
      board_id: demoBoard,
      visited_at: new Date(),
      view: JSON.stringify({ center: { x: 0, y: 0 }, zoom: 1 }),
    })
    .execute();

  await runRetentionIfDue(keeper, daysFromNow(days));

  expect(await countRows(owner, 'board_visit')).toBe(left);
});

it('VWC-05 AK1: with a board opened again at the same moment should keep the visit', async () => {
  const visitedAt = daysFromNow(91);
  await sql`
    insert into board_visit (account_id, board_id, visited_at, view)
    values (${accountOf('jonas')}, ${demoBoard}, now(), '{"center": {"x": 0, "y": 0}, "zoom": 1}')
  `.execute(owner);

  const { running } = await owner.transaction().execute(async (opening) => {
    await sql`update board_visit set visited_at = ${visitedAt}`.execute(opening);
    const deletion = runRetentionIfDue(keeper, visitedAt);
    await expect.poll(waitingForLock).toBe(1);
    return { running: deletion };
  });

  expect((await running)?.counts['visits']).toBe(0);
  expect(await owner.selectFrom('board_visit').select('visited_at').execute()).toEqual([
    { visited_at: visitedAt },
  ]);
});

it.each([
  [30, 30.01, 0],
  [30, 29.99, 1],
  [7, 7.01, 0],
  [7, 6.99, 1],
])(
  'VWC-05 AK2: with a period of %d days and a text removed %d days ago should leave %d',
  async (period, days, left) => {
    await removeText(owner, { board: demoBoard, object: randomUUID(), text: 'Old row' });
    await sql`update organization set deleted_object_days = ${period}`.execute(owner);

    const result = await runRetentionIfDue(keeper, daysFromNow(days));

    expect(result?.failures).toEqual([]);
    expect(await countRows(owner, 'removed_text')).toBe(left);
  },
);

it.each([
  [7, 7.01, 0],
  [7, 6.99, 1],
])(
  'VWC-05 AK2: with a period of %d days and a text of a hidden object removed %d days ago should leave %d',
  async (period, days, left) => {
    const [part, object] = [randomUUID(), randomUUID()];
    await sql`
      insert into withheld_part (board_id, id, type, hidden_by, seq, detached, secret_pictures)
      values (${demoBoard}, ${part}, 'object', ${accountOf('mira')}, 1, '[]', '{}')
    `.execute(owner);
    await sql`
      insert into withheld_object (board_id, object_id, part_id, object)
      values (${demoBoard}, ${object}, ${part}, '{}')
    `.execute(owner);
    await sql`
      insert into withheld_text (board_id, object_id, field, text, removed_at)
      values (${demoBoard}, ${object}, 'row', to_jsonb('Old row'::text), now())
    `.execute(owner);
    await sql`update organization set deleted_object_days = ${period}`.execute(owner);

    const result = await runRetentionIfDue(keeper, daysFromNow(days));

    expect(result?.failures).toEqual([]);
    expect(await countRows(owner, 'withheld_text')).toBe(left);
    expect(await countRows(owner, 'withheld_object')).toBe(1);
  },
);

it('VWC-05 AK2: with a text removed again during the run should keep the new one', async () => {
  const object = randomUUID();
  await removeText(owner, { board: demoBoard, object, text: 'Old row' });
  await sql`update removed_text set removed_at = now() - interval '31 days'`.execute(owner);

  const { running } = await owner.transaction().execute(async (removing) => {
    await sql`
      update removed_text set text = to_jsonb('New row'::text), removed_at = now()
    `.execute(removing);
    const run = runRetentionIfDue(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: run };
  });

  expect((await running)?.counts['removed_texts']).toBe(0);
  expect(await tablesWith(owner, 'New row')).toEqual(['removed_text']);
});

it('VWC-05 AK2: with a text removed again after the old one was erased should keep the new one', async () => {
  const object = randomUUID();
  await removeText(owner, { board: demoBoard, object, text: 'Old row' });
  await sql`update removed_text set removed_at = now() - interval '31 days'`.execute(owner);
  const rule = retentionRules.find(({ name }) => name === 'removed_texts');

  const { removing } = await keeper.transaction().execute(async (erasing) => {
    await rule?.deleteSome(erasing, new Date(), 10);
    const again = removeText(owner, { board: demoBoard, object, text: 'New row' });
    await expect.poll(waitingForLock).toBe(1);
    return { removing: again };
  });

  await removing;
  expect(await tablesWith(owner, 'Old row')).toEqual([]);
  expect(await tablesWith(owner, 'New row')).toEqual(['removed_text']);
});

it('VWC-05 AK1: with requests for access older than 14 days should delete only those', async () => {
  await sql`
    insert into access_request (id, account_id, asked_for, day, board_id, asked_at)
    select gen_random_uuid(), ${accountOf('jonas')}::uuid, ${demoBoard}::uuid, at::date,
      ${demoBoard}::uuid, at
    from unnest(array[now() - interval '15 days', now() - interval '13 days']) as at
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(result?.counts['access_requests']).toBe(1);
  expect(await countRows(owner, 'access_request')).toBe(1);
});

it('VWC-05 AK1: with counted invitations of more than an hour ago should delete only those', async () => {
  await sql`
    insert into invitation_count (account_id, counted_from, invitations, not_found) values
      (${accountOf('mira')}, now() - interval '61 minutes', 20, 0),
      (${accountOf('jonas')}, now() - interval '59 minutes', 20, 0)
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['invitation_counts']).toBe(1);
  const { rows } = await sql`select account_id as person from invitation_count`.execute(owner);
  expect(rows).toEqual([{ person: accountOf('jonas') }]);
});

it('VWC-05 AK1: with visits of the administration that have ended should delete only those', async () => {
  await sql`
    insert into admin_visit (board_id, account_id, reason, until) values
      (${demoBoard}, ${accountOf('mira')}, 'security', now() - interval '1 minute'),
      (${demoBoard}, ${accountOf('jonas')}, 'security', now() + interval '30 minutes')
  `.execute(owner);

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.counts['admin_visits']).toBe(1);
  expect(await countRows(owner, 'admin_visit')).toBe(1);
});

it('VWC-05 AK1: with old and young audit events should delete by kind and age', async () => {
  await addAuditEvent('account.blocked', '12 months 1 day');
  await addAuditEvent('account.blocked', '11 months');
  await addAuditEvent('sign_in', '91 days');
  await addAuditEvent('sign_in_failed', '91 days');
  await addAuditEvent('sign_in', '89 days');

  const result = await runRetentionIfDue(keeper, new Date());

  const left = await owner.selectFrom('audit_event').select('action').execute();
  expect(result?.counts['audit_events']).toBe(3);
  expect(left.map(({ action }) => action).toSorted()).toEqual(['account.blocked', 'sign_in']);
});

it('VWC-05 AK2: with a shorter period from whoever runs the installation should delete by it', async () => {
  await sql`update organization set audit_months = 3`.execute(owner);
  await addAuditEvent('account.blocked', '3 months 1 day');
  await addAuditEvent('account.unblocked', '2 months 27 days');

  const result = await runRetentionIfDue(keeper, new Date());

  const left = await owner.selectFrom('audit_event').select('action').execute();
  expect(result?.failures).toEqual([]);
  expect(result?.counts['audit_events']).toBe(1);
  expect(left).toEqual([{ action: 'account.unblocked' }]);
});

it('VWC-05 AK2: with the roles of the server and the keeper should let nobody change the period of the audit log', async () => {
  const application = connect(asApplication(databaseUrl));

  const attempts = await Promise.allSettled(
    [application, keeper].map((database) =>
      sql`update organization set audit_months = 1`.execute(database),
    ),
  );

  await application.destroy();
  expect(attempts).toMatchObject([
    { status: 'rejected', reason: { code: '42501' } },
    { status: 'rejected', reason: { code: '42501' } },
  ]);
});

it.each([
  [23.9, false],
  [24.1, true],
])(
  'VWC-05 AK1: with a board created %d hours ago should forget the key of the request: %s',
  async (hours, isForgotten) => {
    const now = new Date(Date.now() + hours * 60 * 60_000);

    const result = await runRetentionIfDue(keeper, now);

    const boards = await owner
      .selectFrom('board')
      .select(['creation_key', 'creation_key_at'])
      .execute();
    expect(result?.failures).toEqual([]);
    expect(boards.length).toBeGreaterThan(0);
    for (const { creation_key: key, creation_key_at: since } of boards) {
      expect([key === null, since === null]).toEqual([isForgotten, isForgotten]);
    }
  },
);

it.each([
  [23.9, false],
  [24.1, true],
])(
  'VWC-05 AK1: with a template saved %d hours ago should forget the key of the request: %s',
  async (hours, isForgotten) => {
    const now = new Date();
    await sql`
      insert into template
        (id, organization_id, created_by, creation_key, created_at, name, objects, preview, steps)
      select gen_random_uuid(), organization_id, id, gen_random_uuid(),
        ${now}::timestamptz - make_interval(secs => ${hours * 60 * 60}), 'Ideas', '[]', '[]', '[]'
      from account where id = ${accountOf('mira')}::uuid
    `.execute(owner);

    const result = await runRetentionIfDue(keeper, now);

    const templates = await owner.selectFrom('template').select(['name', 'creation_key']).execute();
    expect(result?.failures).toEqual([]);
    expect(templates.map(({ name, creation_key: key }) => [name, key === null])).toEqual([
      ['Ideas', isForgotten],
    ]);
  },
);

it('VWC-01 AK3: with a clock that is far ahead should still keep young audit events', async () => {
  await addAuditEvent('account.blocked', '1 minute');

  await runRetentionIfDue(keeper, daysFromNow(10_000));

  expect(await countRows(owner, 'audit_event')).toBe(1);
});

it('VWC-05 AK1: with a finished run should record numbers only', async () => {
  await addSessions(2, daysFromNow(-1));
  const now = new Date();

  await runRetentionIfDue(keeper, now);

  const runs = await owner.selectFrom('retention_run').selectAll().execute();
  expect(runs).toEqual([
    {
      at: now,
      counts: {
        boards: 0,
        unused_boards: 0,
        objects: 0,
        sessions: 2,
        sign_in_attempts: 0,
        share_links: 0,
        guest_sessions: 0,
        left_traces: 0,
        entries: 0,
        versions: 0,
        visits: 0,
        comments: 0,
        comment_threads: 0,
        notifications: 0,
        audit_events: 0,
        removed_texts: 0,
        withheld_texts: 0,
        access_requests: 0,
        invitation_counts: 0,
        admin_visits: 0,
        creation_keys: 0,
        recovery_records: 0,
        unused_pictures: 0,
      },
    },
  ]);
});

it('VWC-05 AK1: with a second run in the same night should do nothing', async () => {
  const now = new Date();
  await runRetentionIfDue(keeper, now);

  const result = await runRetentionIfDue(keeper, now);

  expect(result).toBeNull();
});

it('VWC-05 AK1: with two keepers at the same time should run once', async () => {
  const other = connect(asKeeper(databaseUrl));
  const now = new Date();

  const results = await Promise.all([keeper, other].map((each) => runRetentionIfDue(each, now)));

  await other.destroy();
  expect(results.filter((result) => result !== null)).toHaveLength(1);
  expect(await countRows(owner, 'retention_run')).toBe(1);
});

it('VWC-05 AK1: with a rule that fails should name it and apply the others', async () => {
  await sql`revoke delete on session from zukumi_keeper`.execute(owner);
  await addAuditEvent('account.blocked', '13 months');

  const result = await runRetentionIfDue(keeper, new Date());

  const refused = expect.objectContaining({ code: '42501' }) as unknown;
  expect(result?.failures).toEqual([
    { rule: 'sessions', error: refused },
    { rule: 'guest_sessions', error: refused },
  ]);
  expect(result?.counts).toEqual({
    boards: 0,
    unused_boards: 0,
    objects: 0,
    sign_in_attempts: 0,
    share_links: 0,
    left_traces: 0,
    entries: 0,
    versions: 0,
    visits: 0,
    comments: 0,
    comment_threads: 0,
    notifications: 0,
    audit_events: 1,
    removed_texts: 0,
    withheld_texts: 0,
    access_requests: 0,
    invitation_counts: 0,
    admin_visits: 0,
    creation_keys: 0,
    recovery_records: 0,
    unused_pictures: 0,
  });
});
