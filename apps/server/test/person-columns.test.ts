import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { personColumns } from '../src/keeper/person-columns.ts';
import { createDatabase } from './database.ts';

it('VWC-04 AK1: with every id and hash in the database should know what becomes of it', async () => {
  const database = connect(await createDatabase());
  await migrate(database, migrations);

  const { rows } = await sql<{ name: string }>`
    select table_name || '.' || column_name as name
    from information_schema.columns
    where table_schema = 'public' and (
      udt_name in ('uuid', '_uuid', 'bytea')
      -- Name the person whose right has changed.
      or (table_name = 'audit_event' and column_name in ('before', 'after'))
    )
  `.execute(database);

  await database.destroy();
  // A missing name is a new column. Decide in the list of the keeper what happens to it.
  expect(rows.map(({ name }) => name).toSorted()).toEqual(Object.keys(personColumns).toSorted());
});
