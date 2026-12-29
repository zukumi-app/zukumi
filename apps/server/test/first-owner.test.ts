import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AuditLog } from '../src/audit/audit-log.ts';
import { createClock } from '../src/clock.ts';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { admitAccount } from '../src/identity/admit-account.ts';
import type { AccountProfile } from '../src/identity/identity-provider.ts';
import { makeFirstOwner, possibleOwners } from '../src/identity/first-owner.ts';
import { prepareOrganization } from '../src/identity/prepare-organization.ts';
import { createDatabase } from './database.ts';

const auditLog = new AuditLog(createClock());
let database: Database;
let databaseUrl: string;

beforeEach(async () => {
  databaseUrl = await createDatabase();
  database = connect(databaseUrl);
  await migrate(database, migrations);
  await prepareOrganization(database, 'mira@example.org');
});

afterEach(async () => {
  await database.destroy();
});

/** Signs in through a group. */
async function signIn(name: string, email: string | null = null): Promise<Id> {
  const profile: AccountProfile = {
    ...{ isNamed: true, email, isEmailRefuted: false },
    ...{ admission: 'granted' as const, role: null, refreshToken: null },
  };
  const identity = { issuer: 'https://id.example.org', subject: name, displayName: name, profile };
  await database
    .transaction()
    .execute((transaction) => admitAccount(transaction, auditLog, identity, new Date()));
  const { id } = await database
    .selectFrom('account')
    .select('id')
    .where('subject', '=', name)
    .executeTakeFirstOrThrow();
  return id;
}

async function owners(): Promise<string[]> {
  const rows = await database
    .selectFrom('account')
    .select('subject')
    .where('role', '=', 'owner')
    .execute();
  return rows.map(({ subject }) => subject);
}

const make = (account: Id): Promise<void> => makeFirstOwner(database, auditLog, account);

it('VWC-08 AK3: with nobody owning the installation should make somebody who has signed in the owner', async () => {
  const jonas = await signIn('jonas');
  await signIn('aylin');

  await make(jonas);

  const events = await database
    .selectFrom('audit_event')
    .select(['actor_id', 'before', 'after'])
    .where('action', '=', 'account.role_changed')
    .where('target_id', '=', jonas)
    .execute();
  const organization = await database
    .selectFrom('organization')
    .select('first_owner_email')
    .executeTakeFirst();
  expect(await owners()).toEqual(['jonas']);
  expect(events).toEqual([{ actor_id: null, before: 'member', after: 'owner' }]);
  expect(organization).toEqual({ first_owner_email: null });
});

it('VWC-08 AK3: with an owner there should neither list anybody nor make another one', async () => {
  await signIn('mira', 'mira@example.org');
  const jonas = await signIn('jonas');

  await expect(possibleOwners(database)).rejects.toMatchObject({ reason: 'has_owner' });
  await expect(make(jonas)).rejects.toMatchObject({ reason: 'has_owner' });
  expect(await owners()).toEqual(['mira']);
});

it('VWC-08 AK3: with somebody locked should neither list them nor make them the owner', async () => {
  const jonas = await signIn('jonas');
  await signIn('aylin');
  await database
    .updateTable('account')
    .set({ blocked_at: new Date() })
    .where('id', '=', jonas)
    .execute();

  const people = await possibleOwners(database);

  expect(people).toMatchObject([{ name: 'aylin', email: null, role: 'member' }]);
  await expect(make(jonas)).rejects.toMatchObject({ reason: 'not_possible' });
  expect(await owners()).toEqual([]);
});

it('VWC-08 AK3: with somebody who has never signed in should make nobody the owner', async () => {
  await expect(make(randomUUID())).rejects.toMatchObject({ reason: 'not_possible' });
});

it('VWC-08 AK3: with several made the owner at once should end up with exactly one', async () => {
  const accounts = [await signIn('jonas'), await signIn('aylin'), await signIn('emil')];

  const results = await Promise.allSettled([...accounts, ...accounts].map(make));

  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(await owners()).toHaveLength(1);
});

it('VWC-08 AK3: with the first owner signing in at the same moment should end up with exactly one', async () => {
  const jonas = await signIn('jonas');

  await Promise.allSettled([make(jonas), signIn('mira', 'mira@example.org')]);

  expect(await owners()).toHaveLength(1);
});

/** The command as the script on a server calls it. */
function command(...words: string[]): { status: number | null; stdout: string } {
  const entry = fileURLToPath(new URL('../dist/owner.js', import.meta.url));
  return spawnSync(process.execPath, [entry, ...words], {
    encoding: 'utf8',
    env: { DATABASE_URL: databaseUrl },
  });
}

it('VWC-08 AK3: with the command on the server should show a chosen name only as a name, make one the owner and then refuse', async () => {
  const rightToLeft = String.fromCodePoint(0x202e);
  const jonas = await signIn(`Jonas  mira@example.org"  ${rightToLeft}`);

  const listed = command();
  const made = command(jonas);
  const again = command(jonas);

  const today = new Date().toISOString().slice(0, 10);
  expect(listed.stdout).toBe(
    `${jonas}  member  ${today}  no verified address  "Jonas mira@example.org\\" "\n`,
  );
  expect([listed.status, made.status, again.status]).toEqual([0, 0, 1]);
  expect(await owners()).toHaveLength(1);
});
