import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { connect, type Database } from '../../src/database/database.ts';
import { SettingsSeal } from '../../src/identity/settings-seal.ts';
import { createDemoDatabase, settingsKey } from './server.ts';

export const at = new Date('2026-12-01T10:00:00.000Z');
export const later = new Date('2026-12-02T10:00:00.000Z');
export const view = { center: { x: 1, y: 2 }, zoom: 1 };
export const foreignWords = 'Words of somebody else';
export const [person, other, organization]: [Id, Id, Id] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
];
export const [shared, team, project, vote, round]: [Id, Id, Id, Id, Id] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
];
/** Somebody has shut the person out of both. */
export const [closed, closedProject]: [Id, Id] = [randomUUID(), randomUUID()];
export const seal = new SettingsSeal(settingsKey);
export let database: Database;

/** Leaves the columns it does not name to their defaults. */
export async function insert(
  table: string,
  ...rows: readonly Record<string, unknown>[]
): Promise<void> {
  for (const row of rows) {
    const columns = sql.join(Object.keys(row).map((column) => sql.ref(column)));
    await sql`
      insert into ${sql.table(table)} (${columns})
      select ${columns} from jsonb_populate_record(
        null::${sql.table(table)}, ${JSON.stringify(row)}::jsonb
      )
    `.execute(database);
  }
}

function addAccount(id: Id): Promise<void> {
  const name = id === person ? 'Aylin Torun' : 'Somebody Else';
  return insert('account', {
    ...{ id, organization_id: organization, issuer: 'demo', subject: id, display_name: name },
    ...{ email: `${id}@example.org`, color: 'ocean', role: 'member', created_at: at },
  });
}

export function board(id: Id, owner: Id, name: string): Record<string, unknown> {
  return {
    ...{ id, organization_id: organization, owner_id: owner, created_by: owner, name },
    ...{ language: 'en', epoch: randomUUID(), creation_key: randomUUID() },
    created_on: '2026-03-04',
  };
}

/** Ids in the order of the database. */
export const byId = (a: string, b: string): number => (a < b ? -1 : 1);
export const hexOf = (bytes: Buffer): string => `\\x${bytes.toString('hex')}`;
export const wordsOf = (whom: Id, words: string): string =>
  whom === person ? words : foreignWords;
export const theOther = (whom: Id): Id => (whom === person ? other : person);

export interface Section {
  /** The same for both people, so that a section that mixes them up shows it. */
  readonly fill?: (whom: Id) => Promise<void>;
  readonly expected: () => unknown;
}

export const own = randomUUID();
const ids = Object.fromEntries(
  [
    'link',
    'frame',
    'object',
    'note',
    'gone',
    'thread',
    'comment',
    'asked',
    'task',
    'figure',
    'picture',
  ].map((name) => [name, new Map([person, other].map((whom) => [whom, randomUUID()]))]),
);
export function idOf(name: string, whom: Id = person): Id {
  const id = ids[name]?.get(whom);
  if (id === undefined) throw new Error(`There is no ${name}`);
  return id;
}

export async function setUp(): Promise<void> {
  database = connect(await createDemoDatabase());
  await insert('organization', { id: organization, name: 'Club house', default_language: 'en' });
  for (const id of [person, other]) await addAccount(id);
  // As far as their snapshots.
  await insert(
    'board',
    { ...board(shared, other, 'Shared plans'), seq: 1 },
    { ...board(closed, other, foreignWords), seq: 1 },
  );
  await insert('team', {
    ...{ id: team, organization_id: organization, name: 'Club', color: 'ocean', sign: 'leaf' },
    created_at: at,
  });
  await insert(
    'project',
    { id: project, team_id: team, name: 'Spring' },
    { id: closedProject, team_id: team, name: foreignWords },
  );
  await insert('vote', {
    ...{ id: vote, board_id: shared, question: 'Which?', per_person: 3, per_object: 2 },
    ...{ guests_may_vote: false, started_at: at },
  });
  await insert('round', {
    ...{ id: round, board_id: shared, rect: { x: 0, y: 0, width: 1, height: 1 } },
    ...{ names: 'shown', others: 'sheets', starts_at: at, attempts: 0 },
    pointers_at: { x: 0, y: 0 },
  });
}

export async function tearDown(): Promise<void> {
  await database.destroy();
}
