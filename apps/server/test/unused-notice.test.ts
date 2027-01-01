import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { discardUnusedBoards } from '../src/keeper/unused-boards.ts';
import { asKeeper } from './support/keeper.ts';
import { accountOf } from './support/server.ts';
import {
  ask,
  aylin,
  createBoard,
  createTeam,
  mira,
  move,
  prepare,
  putMember,
  reset,
  server,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

const account = `/api/organization/accounts/${accountOf('aylin')}`;

/** Nobody has used the board for long, and the period since the notice is over. */
async function announceLongAgo(board: Id): Promise<void> {
  await sql`
    update board set unused_notice_at = now() - interval '91 days',
      last_used_month = date_trunc('month', now() at time zone 'UTC') - interval '28 months'
    where id = ${board}
  `.execute(server.database);
}

/** How many boards the keeper discards, and whom it tells about the board. */
async function runKeeper(board: Id): Promise<{ discarded: number; told: Id[] }> {
  const keeper = connect(asKeeper(server.databaseUrl));
  const discarded = await discardUnusedBoards(keeper, new Date(), 1000);
  await keeper.destroy();
  const rows = await server.database
    .selectFrom('notification')
    .select('person_id')
    .where('board_id', '=', board)
    .where('kind', '=', 'board_unused')
    .execute();
  return { discarded, told: rows.map(({ person_id: person }) => person).toSorted() };
}

it('VWC-05 AK1: with an announced board handed over should tell the new owner and wait again', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'view');
  await announceLongAgo(board);
  await ask(mira, 'PUT', `${account}/block`);

  await ask(mira, 'POST', `${account}/handover`, { board, to: accountOf('emil') });

  expect(await runKeeper(board)).toEqual({ discarded: 0, told: [accountOf('emil')] });
});

it('VWC-05 AK1: with a team handed over should tell the new owner about its announced boards', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);
  await announceLongAgo(board);
  await ask(mira, 'PUT', `${account}/block`);

  await ask(mira, 'POST', `${account}/handover`, { team, to: accountOf('emil') });

  const { discarded, told } = await runKeeper(board);
  expect(discarded).toBe(0);
  expect(told).toContain(accountOf('emil'));
});

it('VWC-05 AK1: with another owner of the team should tell them before its announced boards go', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  await announceLongAgo(board);

  await putMember(aylin, team, 'emil', 'owner');

  expect(await runKeeper(board)).toEqual({
    discarded: 0,
    told: [accountOf('aylin'), accountOf('emil')].toSorted(),
  });
});

it('VWC-05 AK1: with an announced board moved into a team should tell the owners of the team', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'owner');
  const board = await aylin.createBoard();
  await announceLongAgo(board);

  await move(aylin, board, { type: 'team', team, project: null });

  expect(await runKeeper(board)).toEqual({
    discarded: 0,
    told: [accountOf('aylin'), accountOf('emil')].toSorted(),
  });
});

it('VWC-05 AK1: with a new member who owns nothing should keep the period of announced boards', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  await announceLongAgo(board);

  await putMember(aylin, team, 'emil');

  expect(await runKeeper(board)).toEqual({ discarded: 1, told: [] });
});
