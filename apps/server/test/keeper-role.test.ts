import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AuditLog } from '../src/audit/audit-log.ts';
import { createClock } from '../src/clock.ts';
import { connect, type Database } from '../src/database/database.ts';
import { asApplication } from './database.ts';
import { asKeeper, countRows, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const permissionDenied = '42501';
let owner: Database;
let application: Database;
let keeper: Database;

beforeAll(async () => {
  const databaseUrl = await createDemoDatabase();
  owner = connect(databaseUrl);
  application = connect(asApplication(databaseUrl));
  keeper = connect(asKeeper(databaseUrl));
});

afterAll(async () => {
  await Promise.all([owner, application, keeper].map((database) => database.destroy()));
});

it.each([
  ['read what identifies a session', 'select token_hash from session'],
  ['read names', 'select display_name from account'],
  ['read removed texts', 'select text from removed_text'],
  ['read notes for presenting', 'select text from presenter_note'],
  ['create an account', 'insert into account default values'],
  ['give somebody another role', "update account set role = 'owner'"],
  ['change rights', "update board_access set access_right = 'full'"],
  ['rename a board', "update board set name = 'x'"],
  ['delete a board that is in use', 'delete from board'],
  ['put a board into the trash', 'update board set trashed_at = now()'],
  ['change a snapshot', "update board_snapshot set objects = '[]'"],
  ['change the period of the audit log', 'update organization set audit_months = 1'],
  ['move a picture to another board', 'update media set board_id = gen_random_uuid()'],
  ['change an audit event', "update audit_event set action = 'x'"],
  ['invent an audit event', 'insert into audit_event default values'],
  [
    'give an order in the name of somebody',
    "insert into deletion_order (id, kind, target, ordered_at, ordered_by) values (gen_random_uuid(), 'board', gen_random_uuid(), now(), gen_random_uuid())",
  ],
  ['change what an order names', 'update deletion_order set target = gen_random_uuid()'],
  ['create a table', 'create table own (id integer)'],
])('VWC-01 AK3: with the role of the keeper should not let it %s', async (_case, statement) => {
  const attempt = sql.raw(statement).execute(keeper);

  await expect(attempt).rejects.toMatchObject({ code: permissionDenied });
});

it.each([
  ['change an audit event', "update audit_event set action = 'x'"],
  ['delete an audit event', 'delete from audit_event'],
  ['mark an order as done', 'update deletion_order set finished_at = now()'],
  ['take back an order', 'delete from deletion_order'],
  [
    'give an order that looks done',
    "insert into deletion_order (id, kind, target, ordered_at, finished_at) values (gen_random_uuid(), 'board', gen_random_uuid(), now(), now())",
  ],
])('VWC-01 AK3: with the role of the server should not let it %s', async (_case, statement) => {
  const attempt = sql.raw(statement).execute(application);

  await expect(attempt).rejects.toMatchObject({ code: permissionDenied });
});

it('VWC-01 AK2, SPR-04 AK3: with a recorded event should store codes and ids', async () => {
  const actor = accountOf('mira');

  await application.transaction().execute((transaction) =>
    new AuditLog(createClock()).record(transaction, {
      actor,
      action: 'board.access_changed',
      target: { type: 'board', id: demoBoard },
      before: 'view',
      after: 'edit',
    }),
  );

  const event = await application
    .selectFrom('audit_event')
    .select(['actor_id', 'action', 'target_type', 'target_id', 'before', 'after'])
    .where('target_id', '=', demoBoard)
    .executeTakeFirstOrThrow();
  expect(event).toEqual({
    actor_id: actor,
    action: 'board.access_changed',
    target_type: 'board',
    target_id: demoBoard,
    before: 'view',
    after: 'edit',
  });
});

it('VWC-01 AK3: with an action that fails should record nothing', async () => {
  const target = randomUUID();

  const attempt = application.transaction().execute(async (transaction) => {
    await new AuditLog(createClock()).record(transaction, {
      actor: null,
      action: 'link.revoked',
      target: { type: 'link', id: target },
    });
    throw new Error('stopped');
  });

  await expect(attempt).rejects.toThrow('stopped');
  const { rows } = await sql`
    select from audit_event where target_id = ${target}::uuid
  `.execute(owner);
  expect(rows).toHaveLength(0);
});

it('VWC-01 AK3: with the keeper deleting everything should keep young audit events', async () => {
  await sql`
    insert into audit_event (id, happened_at, action, target_type)
    values (gen_random_uuid(), now(), 'team.created', 'team')
  `.execute(owner);
  const before = await countRows(owner, 'audit_event');

  await sql`delete from audit_event`.execute(keeper);

  expect(await countRows(owner, 'audit_event')).toBe(before);
});
