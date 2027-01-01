import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Id, Right } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeBackup } from '../src/backup/make-backup.ts';
import { connect, type Database } from '../src/database/database.ts';
import { recover, type RecoveryReport } from '../src/recovery/recover.ts';
import { moveRecords } from '../src/recovery/recovery-list.ts';
import { createDatabase } from './database.ts';
import type { Client } from './support/client.ts';
import { dump, load } from './support/dumps.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { ask, createBoard, createTeam, putMember, rightOf } from './support/teams.ts';

const { publicKey } = generateKeyPairSync('x25519');
let root: string;
let before: TestServer;
let after: TestServer;
let recovered: Database;
let report: RecoveryReport;
let boards: Record<string, Id>;
let rightsBefore: Record<string, string>;

const entryOf = (place: string) => `${place}/access/${accountOf('emil')}`;

const rightsOf = async (person: Client): Promise<Record<string, string>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(boards).map(async ([name, id]) => [name, await rightOf(person, id)] as const),
    ),
  );

/** Emil gets the same entries at a board and at the project of another one. */
async function giveEntries(aylin: Client, place: string, kind: string): Promise<void> {
  const give = (right: string) => ask(aylin, 'PUT', entryOf(place), { right });
  if (kind === 'locked') await give('none');
  if (kind === 'lowered') await give('view');
  if (kind === 'changed') {
    await give('none');
    await give('comment');
  }
  if (kind === 'again') {
    await ask(aylin, 'DELETE', entryOf(place));
    await give('none');
  }
  if (kind === 'lifted') {
    await give('none');
    await ask(aylin, 'DELETE', entryOf(place));
  }
}

/** Somebody whose account the backup does not have. */
async function lockNewcomer(aylin: Client, board: Id): Promise<void> {
  const { id } = await before.database
    .insertInto('account')
    .columns([
      'id',
      'organization_id',
      'issuer',
      'subject',
      'display_name',
      'color',
      'role',
      'created_at',
    ])
    .expression((builder) =>
      builder
        .selectFrom('account')
        .select([
          builder.val(randomUUID()).as('id'),
          'organization_id',
          'issuer',
          builder.val('newcomer').as('subject'),
          'display_name',
          'color',
          'role',
          'created_at',
        ])
        .where('id', '=', accountOf('emil')),
    )
    .returning('id')
    .executeTakeFirstOrThrow();
  await aylin.share(board, id, 'none');
}

async function back(changeAfterBackup: () => Promise<void>): Promise<void> {
  const directory = join(root, 'backups');
  const dumped = dump(before.databaseUrl);
  const [dumpPath, settingsKeyPath] = [join(root, 'dump'), join(root, 'settings-key')];
  await writeFile(dumpPath, dumped);
  await writeFile(settingsKeyPath, 'key for settings');
  const dumpDatabase = () => Promise.resolve(dumpPath);
  const source = { dumpDatabase, mediaDirectory: before.mediaDirectory, settingsKeyPath };
  const set = await makeBackup(source, directory, publicKey, new Date());
  await changeAfterBackup();
  await moveRecords(before.database, join(directory, 'changes'), new Date());
  const databaseUrl = await createDatabase();
  load(databaseUrl, dumped);
  recovered = connect(databaseUrl);
  report = await recover(recovered, directory, set);
  after = await startServer({ databaseUrl });
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'zukumi-recovery-rights-'));
  before = await startServer();
  const [aylin, emil] = [await before.signIn('aylin'), await before.signIn('emil')];
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const places: [kind: string, place: string][] = [];
  boards = {};
  for (const kind of ['locked', 'lowered', 'changed', 'again', 'lifted']) {
    const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: kind });
    const [single, inProject] = [
      await createBoard(aylin, team),
      await createBoard(aylin, team, project),
    ];
    boards[`board ${kind}`] = single;
    boards[`project ${kind}`] = inProject;
    places.push([kind, `/api/boards/${single}`], [kind, `/api/projects/${project}`]);
  }
  for (const [kind, place] of places) {
    if (kind === 'again') await ask(aylin, 'PUT', entryOf(place), { right: 'view' });
  }
  const workshop = await aylin.createBoard();
  boards['workshop'] = workshop;
  await aylin.share(workshop, accountOf('emil'), 'comment');
  await aylin.share(workshop, accountOf('jonas'), 'edit');
  await aylin.share(workshop, accountOf('mira'), 'edit');
  await ask(aylin, 'PATCH', `/api/boards/${workshop}/workshop`, { isOpenForEditing: true });
  const facilitators = `/api/boards/${workshop}/workshop/facilitators`;
  const named = [accountOf('jonas'), accountOf('mira')];
  await ask(aylin, 'PUT', facilitators, { mode: 'editors', named });

  const decide = (isAllowed: boolean) =>
    before.database.updateTable('organization').set({ allows_hiding_pointer: isAllowed }).execute();
  await decide(false);
  const switchOn = (plugins: string[]) =>
    before.database.updateTable('organization').set({ plugins }).execute();
  await switchOn(['markdown']);

  await back(async () => {
    await decide(true);
    await switchOn([]);
    for (const [kind, place] of places) await giveEntries(aylin, place, kind);
    await ask(aylin, 'PUT', facilitators, { mode: 'named', named: [accountOf('mira')] });
    await ask(aylin, 'PATCH', `/api/boards/${workshop}/workshop`, { isOpenForEditing: false });
    await aylin.share(await createBoard(aylin, team), accountOf('emil'), 'none');
    await lockNewcomer(aylin, boards['board locked'] ?? '');
    rightsBefore = await rightsOf(emil);
  });
}, 120_000);

afterAll(async () => {
  await Promise.all([before.close(), after.close(), recovered.destroy()]);
  await rm(root, { recursive: true });
});

it('ZUG-10 AK1: with entries set for the first time after the backup should give nobody more', async () => {
  const emil = await after.signIn('emil');

  const rights = await rightsOf(emil);

  expect(rights).toEqual({
    'board locked': '404',
    'project locked': '404',
    'board lowered': 'view',
    'project lowered': 'view',
    'board changed': 'comment',
    'project changed': 'comment',
    'board again': '404',
    'project again': '404',
    'board lifted': 'edit',
    'project lifted': 'edit',
    workshop: 'comment',
  });
  expect(rights).toEqual(rightsBefore);
});

it('with entries of a board or a person from after the backup should count them apart from failures', () => {
  // The newcomer, and at the new board both Emil and Aylin, who has created it.
  expect(report).toMatchObject({ failures: [], skipped: 3 });
});

it('with the moderation limited after the backup should keep it with the same people', async () => {
  const { workshop = '' } = boards;

  const { moderation } = await recovered
    .selectFrom('board')
    .select('moderation')
    .where('id', '=', workshop)
    .executeTakeFirstOrThrow();
  const people = await recovered
    .selectFrom('board_facilitator')
    .select('person_id')
    .where('board_id', '=', workshop)
    .execute();

  expect(moderation).toBe('named');
  expect(people).toEqual([{ person_id: accountOf('mira') }]);
});

it('with hidden pointers allowed after the backup should keep them hidden', async () => {
  const { allows_hiding_pointer: isAllowed } = await recovered
    .selectFrom('organization')
    .select('allows_hiding_pointer')
    .executeTakeFirstOrThrow();

  expect(isAllowed).toBe(true);
});

it('with a plugin switched off after the backup should keep it off', async () => {
  const { plugins } = await recovered
    .selectFrom('organization')
    .select('plugins')
    .executeTakeFirstOrThrow();

  expect(plugins).toEqual([]);
});

it('with two changes at once should note last what applies in the end', async () => {
  const { 'board lowered': board = '' } = boards;
  const give = (database: Database, right: Right) =>
    database
      .updateTable('board_access')
      .set({ access_right: right })
      .where('board_id', '=', board)
      .where('account_id', '=', accountOf('emil'))
      .execute();

  await before.database.transaction().execute(async (earlier) => {
    await sql`select now()`.execute(earlier);
    await give(before.database, 'edit');
    await give(earlier, 'none');
  });

  const { rows } = await sql<{ change: unknown }>`
    select change from recovery_record where source = 'board_access' order by happened_at
  `.execute(before.database);
  expect(rows.map(({ change }) => change)).toEqual([
    { access_right: 'edit' },
    { access_right: 'none' },
  ]);
});
