import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { expect, it, onTestFinished } from 'vitest';
import { connect } from '../src/database/database.ts';
import { countRows } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const script = readFileSync(new URL('../../../deploy/zukumi', import.meta.url), 'utf8');

it.each([
  ['this version', []],
  ['a version that could not send mail', ['outgoing_mail', 'sent_mail']],
])(
  'VWC-04: with a kept database of %s should end its sessions and keep its boards',
  async (_case, missing) => {
    const database = connect(await createDemoDatabase());
    onTestFinished(() => database.destroy());
    for (const table of missing) await sql`drop table ${sql.table(table)}`.execute(database);
    await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    values (sha256('a'), ${accountOf('mira')}, now(), now() + interval '1 day')
  `.execute(database);
    const boards = await countRows(database, 'board');
    const [, statement = ''] = /^empty_kept='([^']+)'/m.exec(script) ?? [];

    await sql.raw(statement).execute(database);

    expect(await countRows(database, 'session')).toBe(0);
    expect(await countRows(database, 'board')).toBe(boards);
  },
);
