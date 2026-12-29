import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import {
  columnsWithOwnPictures,
  columnsWithoutPictures,
  columnsWithPictures,
} from '../src/keeper/content-columns.ts';
import { ownersOfFiles } from '../src/keeper/erase-files.ts';
import { createDatabase } from './database.ts';

let database: Database;

beforeAll(async () => {
  database = connect(await createDatabase());
  await migrate(database, migrations);
});

afterAll(async () => {
  await database.destroy();
});

async function columnsOf(...types: readonly string[]): Promise<string[]> {
  const { rows } = await sql<{ name: string }>`
    select table_name || '.' || column_name as name
    from information_schema.columns
    where table_schema = 'public' and table_name not like 'kysely%'
      and udt_name = any(${types}::text[])
  `.execute(database);
  return rows.map(({ name }) => name).toSorted();
}

it('VWC-05 AK1: with every column that could name a picture should know whether it does', async () => {
  const columns = await columnsOf('uuid', '_uuid', 'json', 'jsonb', 'text', '_text', 'varchar');

  // A missing name is a new column. Decide in the list of the keeper whether it can name a picture of
  // a board. If it can and the list does not say so, people lose those pictures after 30 days.
  expect(columns).toEqual(
    [
      ...columnsWithPictures,
      ...columnsWithOwnPictures,
      ...Object.entries(columnsWithoutPictures).flatMap(([table, names]) =>
        names.map((name) => `${table}.${name}`),
      ),
    ].toSorted(),
  );
});

it('VWC-05 AK1: with a column that names pictures should find those of a single board', async () => {
  const columns = await columnsOf('uuid');

  const boards = columnsWithPictures.map((name) => `${name.split('.')[0] ?? ''}.board_id`);

  expect(boards.filter((name) => !columns.includes(name))).toEqual([]);
});

it('BRD-04 AK1: with everything that has pictures of its own should be known before files are deleted', async () => {
  const { rows } = await sql<{ name: string }>`
    select distinct case
      -- These are replaced as a whole, so the file lies under the id of the picture.
      when pictures.relname in ('team_logo', 'account_picture') then pictures.relname
      else owner.relname
    end as name
    from pg_constraint as link
    join pg_class as pictures on pictures.oid = link.conrelid
    join pg_class as owner on owner.oid = link.confrelid
    join pg_attribute as checksum on checksum.attrelid = link.conrelid
    where link.contype = 'f' and checksum.attname = 'sha256'
  `.execute(database);

  // A missing name is the owner of a new table with pictures. Without it, the keeper may delete their
  // files.
  expect(rows.map(({ name }) => name).toSorted()).toEqual([...ownersOfFiles].toSorted());
});
