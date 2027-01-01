import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { ownersOfFiles } from '../src/keeper/erase-files.ts';
import { eraseOwnerlessFiles } from '../src/keeper/ownerless-files.ts';
import { asKeeper } from './support/keeper.ts';
import { putLogo } from './support/logos.ts';
import {
  addPicture,
  aylin,
  boardWith,
  createTeam,
  hasFilesOf,
  saved,
  server,
  setUp,
  tearDown,
} from './support/own-templates.ts';

const nothing = { count: 0, failures: [] };
let keeper: Database;
let files: BoardFiles;

beforeEach(async () => {
  await setUp();
  keeper = connect(asKeeper(server.databaseUrl));
  files = new BoardFiles(server.mediaDirectory);
});

afterEach(async () => {
  await keeper.destroy();
  await tearDown();
});

const hoursFromNow = (hours: number): Date => new Date(Date.now() + hours * 60 * 60_000);

async function addFiles(place: Id = randomUUID()): Promise<Id> {
  await mkdir(join(server.mediaDirectory, place), { recursive: true });
  await writeFile(join(server.mediaDirectory, place, 'ab'.repeat(32)), 'picture');
  return place;
}

/** Makes it the picture of somebody. */
async function ownAsPerson(place: Id): Promise<void> {
  await sql`
    insert into account_picture (id, account_id, type, bytes, sha256)
    select ${place}::uuid, id, 'image/webp', 1, sha256('picture') from account limit 1
  `.execute(server.database);
}

/** One of every kind, each with a file. */
async function addOwners(): Promise<Record<(typeof ownersOfFiles)[number], Id>> {
  const board = await boardWith('Plans');
  await addPicture(board);
  const { id: template } = await saved(aylin, board);
  const team = await createTeam();
  expect((await putLogo(aylin, team)).status).toBe(200);
  const { id: logo } = await server.database
    .selectFrom('team_logo')
    .select('id')
    .executeTakeFirstOrThrow();
  const picture = await addFiles();
  await ownAsPerson(picture);
  return { board, template, team_logo: logo, account_picture: picture };
}

it.each(ownersOfFiles)(
  'BRD-04 AK1: with a %s the database no longer knows should delete its files only',
  async (table) => {
    const owners = await addOwners();
    await sql`delete from ${sql.table(table)} where id = ${owners[table]}::uuid`.execute(
      server.database,
    );

    const erased = await eraseOwnerlessFiles(keeper, files, hoursFromNow(25));

    expect(erased).toEqual({ count: 1, failures: [] });
    for (const kind of ownersOfFiles) {
      expect([kind, await hasFilesOf(owners[kind])]).toEqual([kind, kind !== table]);
    }
  },
);

it('with files that came less than a day ago should wait for their owner', async () => {
  const place = await addFiles();

  const erased = await eraseOwnerlessFiles(keeper, files, hoursFromNow(23));

  expect(erased).toEqual(nothing);
  expect(await hasFilesOf(place)).toBe(true);
});

it('with an owner that comes after the files were listed should keep them', async () => {
  const place = await addFiles();
  const list = files.unchangedSince.bind(files);
  files.unchangedSince = async (then) => {
    const listed = await list(then);
    await ownAsPerson(place);
    return listed;
  };

  const erased = await eraseOwnerlessFiles(keeper, files, hoursFromNow(25));

  expect(erased).toEqual(nothing);
  expect(await hasFilesOf(place)).toBe(true);
});

it.each(ownersOfFiles)('with a %s that cannot be read should fail and keep all', async (table) => {
  const place = await addFiles();
  await sql`revoke select on ${sql.table(table)} from zukumi_keeper`.execute(server.database);

  await expect(eraseOwnerlessFiles(keeper, files, hoursFromNow(25))).rejects.toThrow(
    'permission denied',
  );

  expect(await hasFilesOf(place)).toBe(true);
});

it('with a database that knows no owner at all should report it and keep all', async () => {
  const place = await addFiles();
  await sql`truncate board, template, team_logo, account_picture cascade`.execute(server.database);

  const { count, failures } = await eraseOwnerlessFiles(keeper, files, hoursFromNow(25));

  expect(count).toBe(0);
  expect(failures).toHaveLength(1);
  expect(await hasFilesOf(place)).toBe(true);
});

it('with the database from before a recovery still there should keep all until it is gone', async () => {
  const place = await addFiles();
  const name = `${new URL(server.databaseUrl).pathname.slice(1)}_before_20261229120000`;
  await sql`create database ${sql.id(name)}`.execute(server.database);

  const meanwhile = await eraseOwnerlessFiles(keeper, files, hoursFromNow(400));
  await sql`drop database ${sql.id(name)}`.execute(server.database);
  const wasKept = await hasFilesOf(place);
  const afterwards = await eraseOwnerlessFiles(keeper, files, hoursFromNow(400));

  expect([meanwhile, wasKept]).toEqual([nothing, true]);
  expect(afterwards).toEqual({ count: 1, failures: [] });
  expect(await hasFilesOf(place)).toBe(false);
});
