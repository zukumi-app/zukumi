import { existsSync } from 'node:fs';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { loadBoard } from '../src/document/document-store.ts';
import { eraseDueAccounts } from '../src/keeper/erase-account.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { addNote, countRows, demoBoard, tablesWith, takeSnapshot } from './support/keeper.ts';
import {
  addPersonalBoard,
  addPicture,
  addTeam,
  aMinuteAgo,
  columnsNaming,
  columnsToErase,
  exists,
  host,
  keeper,
  order,
  owner,
  person,
  personalBoard,
  place,
  prepareTests,
  secret,
  sharedBoard,
} from './keeper-accounts-setup.ts';

prepareTests();

/** What moving the board there does. */
async function moveToTeam(board: Id, team: Id): Promise<void> {
  await sql`
    update board set owner_id = null, team_id = ${team}, member_default = 'edit'
    where id = ${board}::uuid
  `.execute(owner);
}

it('VWC-04 AK1: with an account whose time has come should leave nothing but its id', async () => {
  expect(await columnsNaming(person)).toEqual(columnsToErase);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toEqual({ erased: 1, failures: [] });
  expect(await columnsNaming(person)).toEqual([]);
  expect(await countRows(owner, 'provider_grant')).toBe(0);
  for (const text of ['Aylin Torun', 'aylin@example.org', 'subject-of-aylin', secret]) {
    expect(await tablesWith(owner, text)).toEqual([]);
  }
});

it('VWC-04 AK1: with an account deleted should tell that a member was there', async () => {
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const former = await owner.selectFrom('former_person').selectAll().execute();
  expect(former).toEqual([{ id: person, kind: 'member' }]);
});

it('VWC-04 AK1: with personal boards should delete them with their pictures', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  expect(await exists('board', personalBoard)).toBe(false);
  expect(existsSync(picture)).toBe(false);
});

it('VWC-04 AK1: with more personal boards than a statement has parameters should delete all of them', async () => {
  await sql`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch)
    select gen_random_uuid(), organization_id, ${person}::uuid, ${person}::uuid, gen_random_uuid(),
      'One of many', 'en', gen_random_uuid()
    from board cross join generate_series(1, 13108) where id = ${demoBoard}::uuid
  `.execute(owner);
  const own = await owner.selectFrom('board').select('id').where('owner_id', '=', person).execute();
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  const orders = await owner
    .selectFrom('deletion_order')
    .select('target')
    .where('kind', '=', 'board')
    .execute();
  expect(result).toEqual({ erased: 1, failures: [] });
  expect(new Set(orders.map(({ target }) => target))).toEqual(new Set(own.map(({ id }) => id)));
});

it('VWC-04 AK1: with boards of others should keep contents, authors and pictures', async () => {
  const note = await addNote(owner, sharedBoard, 'Still needed');
  await sql`
    insert into note_reaction (board_id, object_id, person_id, emoji)
    values (${sharedBoard}, ${note.id}, ${person}, 'heart')
  `.execute(owner);
  const picture = await addPicture(sharedBoard);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const board = await loadBoard(owner, sharedBoard);
  expect(board?.state.objects.has(note.id)).toBe(true);
  expect(await tablesWith(owner, person)).toEqual(
    expect.arrayContaining(['comment', 'note_reaction']),
  );
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK4: with a personal board handed over should keep it', async () => {
  const picture = await addPicture(personalBoard);
  await sql`update board set owner_id = ${host} where id = ${personalBoard}`.execute(owner);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1: with a link on the board of somebody else should keep it and its guests', async () => {
  const links = await owner.selectFrom('share_link').selectAll().orderBy('id').execute();
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  expect(links.map(({ created_by }) => created_by)).toContain(person);
  expect(await owner.selectFrom('share_link').selectAll().orderBy('id').execute()).toEqual(links);
  expect(await countRows(owner, 'guest')).toBe(1);
});

it('VWC-04 AK1, ZUG-09 AK2: with a board created for a team should keep all of it for the team', async () => {
  const board = await addPersonalBoard();
  await moveToTeam(board, await addTeam([person, host]));
  await takeSnapshot(owner, demoBoard);
  await sql`
    insert into board_snapshot (board_id, seq, objects, created_at)
    select ${board}::uuid, seq, objects, created_at from board_snapshot where board_id = ${demoBoard}
  `.execute(owner);
  const picture = await addPicture(board);
  const before = await loadBoard(owner, board);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  const stored = await owner
    .selectFrom('board')
    .select(['owner_id', 'created_by'])
    .where('id', '=', board)
    .executeTakeFirst();
  expect(result).toEqual({ erased: 1, failures: [] });
  expect(stored).toEqual({ owner_id: null, created_by: person });
  expect(before?.state.objects.size).toBeGreaterThan(0);
  expect(await loadBoard(owner, board)).toEqual(before);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1, ZUG-09 AK2: with one board moved to a team should delete only the personal one', async () => {
  const moved = await addPersonalBoard();
  await moveToTeam(moved, await addTeam([person, host]));
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  expect(await exists('board', moved)).toBe(true);
  expect(await exists('board', personalBoard)).toBe(false);
});
