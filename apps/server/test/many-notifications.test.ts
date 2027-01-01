import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Notifications } from '../src/notifications/notifications.ts';
import { ReportNotices } from '../src/reports/report-notices.ts';
import { startServer, type TestServer } from './support/server.ts';

let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});

afterAll(() => server.close());

it('with tens of thousands of people to tell should tell all of them', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  const notifications = server.app.get(Notifications);
  const wanted = Array.from({ length: 33_000 }, () => ({
    person: randomUUID(),
    kind: 'reported' as const,
    board,
    actor: null,
  }));

  await server.database
    .transaction()
    .execute((transaction) => notifications.add(transaction, wanted));

  const told = await server.database
    .selectFrom('notification')
    .select('person_id as person')
    .where('board_id', '=', board)
    .execute();
  expect(new Set(told.map(({ person }) => person))).toEqual(
    new Set(wanted.map(({ person }) => person)),
  );
});

it('ZUS-11 AK4: with tens of thousands of moderators should tell all of them about a report', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  const people = 66_000;
  await sql`
    with added as (
      insert into account (
        id, organization_id, issuer, subject, display_name, color, role, created_at
      )
      select gen_random_uuid(), organization_id, 'test', 'many ' || number, 'Somebody', 'ocean',
        'member', now()
      from board, generate_series(1, ${people}::int) as number where board.id = ${board}::uuid
      returning id
    )
    insert into board_access (board_id, account_id, access_right)
    select ${board}::uuid, id, 'edit' from added
  `.execute(server.database);
  const shownAt = new Date(Date.now() + 60 * 60_000);
  await server.database
    .insertInto('report')
    .values({
      id: randomUUID(),
      board_id: board,
      object_id: randomUUID(),
      thread_id: null,
      comment_id: null,
      shown_at: shownAt,
      resolved_at: null,
    })
    .execute();

  const announce = await server.app.get(ReportNotices).claim(shownAt);

  const { told } = await server.database
    .selectFrom('notification')
    .select(sql<number>`count(distinct person_id)::integer`.as('told'))
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  expect(announce).not.toBeNull();
  // The owner as well.
  expect(told).toBe(people + 1);
});
