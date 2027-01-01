import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { retentionRules } from '../src/keeper/retention-rules.ts';
import { countRows, demoBoard, takeSnapshot } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

let owner: Database;

beforeEach(async () => {
  owner = connect(await createDemoDatabase());
});

afterEach(async () => {
  await owner.destroy();
});

it('VWC-05 AK1: with the clocks changed since then should still keep entries for seven whole days', async () => {
  const entries = await countRows(owner, 'board_entry');
  await sql`
    update board_entry set created_at = timestamptz '2027-03-25T12:30:00Z'
  `.execute(owner);
  await takeSnapshot(owner, demoBoard);
  const rule = retentionRules.find(({ name }) => name === 'entries');

  const deleted = await owner.connection().execute(async (connection) => {
    await sql`set time zone 'Europe/Berlin'`.execute(connection);
    return rule?.deleteSome(connection, new Date('2027-04-01T12:00:00Z'), 1000);
  });

  expect(deleted).toBe(0);
  expect(await countRows(owner, 'board_entry')).toBe(entries);
});

it.each([
  ['spring, half an hour before the end', '2027-04-01T12:00:00Z', 719.5, 0],
  ['spring, half an hour after the end', '2027-04-01T12:00:00Z', 720.5, 1],
  ['autumn, half an hour before the end', '2027-11-05T12:00:00Z', 719.5, 0],
  ['autumn, half an hour after the end', '2027-11-05T12:00:00Z', 720.5, 1],
])(
  'VWC-05 AK1: with the clocks changed in %s should end the session of a guest as the server does',
  async (_case, end, hours, count) => {
    const now = new Date(end);
    const seenAt = new Date(now.getTime() - hours * 60 * 60_000);
    const [link, guest] = [randomUUID(), randomUUID()];
    await sql`
      insert into share_link (id, board_id, token_hash, access_right, created_by, created_at, expires_at)
      values (${link}, ${demoBoard}, sha256('link'), 'edit', ${accountOf('mira')}, ${seenAt},
        ${now}::timestamptz + interval '1 day')
    `.execute(owner);
    await sql`
      insert into guest (id, link_id, name, color, preferences, created_at, seen_at)
      values (${guest}, ${link}, 'Robin', 'ocean', '{}', ${seenAt}, ${seenAt})
    `.execute(owner);
    await sql`
      insert into session (token_hash, guest_id, created_at, expires_at)
      values (sha256('session'), ${guest}, ${seenAt}, ${now}::timestamptz + interval '1 day')
    `.execute(owner);
    const rule = retentionRules.find(({ name }) => name === 'guest_sessions');

    const deleted = await owner.connection().execute(async (connection) => {
      await sql`set time zone 'Europe/Berlin'`.execute(connection);
      return rule?.deleteSome(connection, now, 1000);
    });

    expect(deleted).toBe(count);
  },
);
