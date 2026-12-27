import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { demoId } from '../src/identity/demo-persons.ts';
import { appendEntries, takeSnapshot } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const [emil, mira] = [accountOf('emil'), accountOf('mira')];
let database: Database;
let team: Id;

beforeAll(async () => {
  database = connect(await createDemoDatabase());
  team = randomUUID();
  await database
    .insertInto('team')
    .values({
      id: team,
      organization_id: demoId('organization'),
      name: 'Workshop',
      color: 'ocean',
      sign: 'leaf',
      created_at: new Date(),
    })
    .execute();
  await database
    .insertInto('team_member')
    .values([
      { team_id: team, account_id: mira, role: 'owner' },
      { team_id: team, account_id: emil, role: 'member' },
    ])
    .execute();
});

afterAll(async () => {
  await database.destroy();
});

async function createBoard(place: { owner_id: Id } | { team_id: Id; member_default: 'edit' }) {
  const board = randomUUID();
  await database
    .insertInto('board')
    .values({
      id: board,
      organization_id: demoId('organization'),
      created_by: emil,
      ...place,
      name: 'Board of Emil',
      language: 'en',
      epoch: randomUUID(),
      creation_key: randomUUID(),
    })
    .execute();
  return board;
}

/** Saves a note of Emil as an entry and in the snapshot. */
async function writeNote(board: Id): Promise<Id> {
  const demo = await loadBoard(database, demoId('board/en'));
  const example = [...(demo?.state.objects.values() ?? [])].find(({ kind }) => kind === 'note');
  if (example?.kind !== 'note') throw new Error('The demo board has no note');
  const id = randomUUID();
  const object = { ...example, id, createdSeq: 1, props: { ...example.props, author: emil } };
  await appendEntries(database, board, [{ op: 'create', object }]);
  await takeSnapshot(database, board);
  return id;
}

async function addPicture(board: Id): Promise<Id> {
  const id = randomUUID();
  await database
    .insertInto('media')
    .values({
      id,
      board_id: board,
      type: 'image/png',
      width: 1,
      height: 1,
      bytes: 1,
      sha256: Buffer.alloc(32),
      created_at: new Date(),
    })
    .execute();
  return id;
}

it('VWC-04 AK1, ZUG-09 AK2: with the account of the creator deleted should keep the boards of the team', async () => {
  const [created, moved, personal] = [
    await createBoard({ team_id: team, member_default: 'edit' }),
    await createBoard({ owner_id: emil }),
    await createBoard({ owner_id: emil }),
  ];
  await database
    .updateTable('board')
    .set({ owner_id: null, team_id: team, member_default: 'edit' })
    .where('id', '=', moved)
    .execute();
  const note = await writeNote(created);
  const picture = await addPicture(created);

  await sql`delete from account where id = ${emil}::uuid`.execute(database);

  const left = await database
    .selectFrom('board')
    .select(['id', 'owner_id', 'team_id', 'created_by'])
    .where('id', 'in', [created, moved, personal])
    .orderBy('id')
    .execute();
  const contents = await loadBoard(database, created);
  const pictures = await database.selectFrom('media').select('id').execute();
  expect(left).toEqual(
    [created, moved]
      .toSorted()
      .map((id) => ({ id, owner_id: null, team_id: team, created_by: emil })),
  );
  expect(contents?.state.objects.get(note)?.props).toMatchObject({ author: emil });
  expect(pictures).toEqual([{ id: picture }]);
});
