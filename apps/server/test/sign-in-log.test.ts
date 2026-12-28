import { problemSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { repeat } from './support/batches.ts';
import { Client, type Answer } from './support/client.ts';
import { fromNewAddress } from './support/guests.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const quietMs = 10 * 60 * 1000;
/** Every refusal takes at least this long, less what a timer may be early. */
const shortestRefusalMs = 290;
let server: TestServer;

beforeEach(async () => {
  server = await startServer();
});

afterEach(async () => {
  await server.close();
});

function attempt(person: string): Promise<Answer> {
  return new Client(server.url).request('POST', '/auth/demo', {
    body: { person },
    headers: fromNewAddress(),
  });
}

function eventsInLog() {
  return server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'action', 'target_type', 'target_id', 'before', 'after'])
    .orderBy('happened_at')
    .execute();
}

async function blockEmil(): Promise<void> {
  await server.database
    .updateTable('account')
    .set({ blocked_at: new Date() })
    .where('id', '=', accountOf('emil'))
    .execute();
}

const failureOf = (account: string | null) => ({
  actor_id: null,
  action: 'sign_in_failed',
  target_type: 'account',
  target_id: account,
  before: null,
  after: null,
});

it.each(['mira', 'jonas'] as const)(
  'VWC-01 AK1: with %s from the administration signing in should record it',
  async (person) => {
    await server.signIn(person);

    expect(await eventsInLog()).toEqual([
      {
        actor_id: accountOf(person),
        action: 'sign_in',
        target_type: 'account',
        target_id: accountOf(person),
        before: null,
        after: null,
      },
    ]);
  },
);

it('VWC-01 AK2: with the administration signing in should note the time of the server', async () => {
  const ahead = 60 * 60 * 1000;
  server.advanceTime(ahead);
  const startedAt = Date.now() + ahead;

  await server.signIn('mira');

  const { happened_at } = await server.database
    .selectFrom('audit_event')
    .select('happened_at')
    .executeTakeFirstOrThrow();
  expect(happened_at.getTime()).toBeGreaterThanOrEqual(startedAt);
  expect(happened_at.getTime()).toBeLessThanOrEqual(Date.now() + ahead);
});

it.each(['aylin', 'lotte'] as const)(
  'VWC-01 AK5: with %s, who does not belong to the administration, signing in should record nothing',
  async (person) => {
    await server.signIn(person);

    expect(await eventsInLog()).toEqual([]);
  },
);

it('VWC-01 AK1: with an unknown person should record the attempt, but not what was entered', async () => {
  await attempt('Quarzgarten');

  const stored = await sql`select row_to_json(audit_event) as entry from audit_event`.execute(
    server.database,
  );
  expect(await eventsInLog()).toEqual([failureOf(null)]);
  expect(JSON.stringify(stored.rows)).not.toContain('Quarzgarten');
});

it('VWC-01 AK1: with a blocked account should record whose it is and answer as for an unknown person', async () => {
  await blockEmil();

  const answers = await Promise.all([attempt('emil'), attempt('nobody')]);

  // Every request has an id of its own, whoever it is about.
  const [blocked, unknown] = answers.map(({ status, body }) => ({
    status,
    body: { ...problemSchema.parse(body), requestId: null },
  }));
  expect(blocked).toEqual(unknown);
  expect(await eventsInLog()).toEqual(
    expect.arrayContaining([failureOf(accountOf('emil')), failureOf(null)]),
  );
});

it('VWC-01 AK1: with a refused sign-in should take its time whether there is an account or not', async () => {
  await blockEmil();
  const timeOf = async (person: string): Promise<number> => {
    const start = performance.now();
    await attempt(person);
    return performance.now() - start;
  };

  const times = [await timeOf('emil'), await timeOf('nobody'), await timeOf('\u0000')];

  expect(times.filter((time) => time < shortestRefusalMs)).toEqual([]);
});

it('VWC-01 AK1: with many attempts from many addresses should record one in ten minutes', async () => {
  await repeat(30, () => attempt('nobody'));
  server.advanceTime(quietMs + 1_000);

  await attempt('nobody');

  expect(await eventsInLog()).toEqual([failureOf(null), failureOf(null)]);
});

it('VWC-01 AK1: with a log that cannot be written should let nobody from the administration in', async () => {
  await sql`revoke insert on audit_event from zukumi_app`.execute(server.database);

  const { status, headers } = await attempt('mira');

  const sessions = await server.database.selectFrom('session').select('account_id').execute();
  expect(status).toBe(500);
  expect(headers.get('set-cookie')).toBeNull();
  expect(sessions).toEqual([]);
});
