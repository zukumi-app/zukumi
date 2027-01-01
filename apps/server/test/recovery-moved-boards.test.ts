import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { eraseDueAccounts } from '../src/keeper/erase-account.ts';
import type { RecoveryRecord } from '../src/recovery/recovery-list.ts';
import { replayRecords } from '../src/recovery/replay.ts';
import {
  addTeam,
  aMinuteAgo,
  exists,
  host,
  keeper,
  order,
  owner,
  person,
  personalBoard,
  prepareTests,
} from './keeper-accounts-setup.ts';

prepareTests();

const record = (
  source: string,
  key: RecoveryRecord['key'],
  change: RecoveryRecord['change'],
): RecoveryRecord => ({ id: 1, at: aMinuteAgo().toISOString(), source, key, change });

const moved = (team: Id, project: Id | null): RecoveryRecord =>
  record(
    'board',
    { id: personalBoard },
    {
      ...{ owner_id: null, team_id: team, project_id: project, member_default: 'edit' },
      ...{ export_right: 'view', author_display: 'on_hover', trashed_at: null },
    },
  );
const givenTo = (account: Id): RecoveryRecord =>
  record('board', { id: personalBoard }, { owner_id: account, team_id: null });
const accountDeleted = (): RecoveryRecord => record('account', { id: person }, null);

const placeOf = (board: Id) =>
  owner
    .selectFrom('board')
    .select(['owner_id', 'team_id', 'project_id'])
    .where('id', '=', board)
    .executeTakeFirst();

/** Whether the account is locked, but no longer waits for its deletion. */
async function isLockedOnly(): Promise<boolean> {
  const account = await owner
    .selectFrom('account')
    .select(['blocked_at', 'deletion_at'])
    .where('id', '=', person)
    .executeTakeFirstOrThrow();
  return account.blocked_at !== null && account.deletion_at === null;
}

const boardFailed = () => ({ source: 'board', key: { id: personalBoard }, reason: '23503' });
const accountKept = () => ({
  source: 'account',
  key: { id: person, board_id: personalBoard },
  reason: 'owns_moved_board',
});

it('with a board moved to a project deleted since should keep it in the team', async () => {
  const [team, project] = [await addTeam([host]), randomUUID()];

  const { failures } = await replayRecords(owner, [
    moved(team, project),
    record('project', { id: project }, null),
    accountDeleted(),
  ]);
  await eraseDueAccounts(keeper, new Date());

  expect(failures).toEqual([]);
  expect(await placeOf(personalBoard)).toEqual({ owner_id: null, team_id: team, project_id: null });
  expect(await exists('account', person)).toBe(false);
});

it.each([
  ['deleted since', () => [accountDeleted()]],
  ['about to be deleted at the backup', () => []],
])(
  'with a board moved to a team the backup does not know should keep it and its former owner %s',
  async (_case, more) => {
    await order(aMinuteAgo());

    const { failures } = await replayRecords(owner, [moved(randomUUID(), null), ...more()]);
    const result = await eraseDueAccounts(keeper, new Date());

    expect(failures).toEqual([boardFailed(), accountKept()]);
    expect(result).toEqual({ erased: 0, failures: [] });
    expect(await isLockedOnly()).toBe(true);
    expect(await exists('board', personalBoard)).toBe(true);
  },
);

it('with a board that stayed with its owner should delete both', async () => {
  const { failures } = await replayRecords(owner, [accountDeleted()]);
  await eraseDueAccounts(keeper, new Date());

  expect(failures).toEqual([]);
  expect(await exists('account', person)).toBe(false);
  expect(await exists('board', personalBoard)).toBe(false);
});

it.each([
  ['a project from after the backup', async () => moved(await addTeam([host]), randomUUID())],
  ['a person from after the backup', () => Promise.resolve(givenTo(randomUUID()))],
])('with a board given to %s should not delete it with its former owner', async (_case, give) => {
  const { failures } = await replayRecords(owner, [await give(), accountDeleted()]);
  await eraseDueAccounts(keeper, new Date());

  expect(failures).toEqual([boardFailed(), accountKept()]);
  expect(await isLockedOnly()).toBe(true);
  expect(await placeOf(personalBoard)).toMatchObject({ owner_id: person });
});

it('with a board taken back after the move should delete it with its owner', async () => {
  const { failures } = await replayRecords(owner, [
    moved(randomUUID(), null),
    givenTo(person),
    accountDeleted(),
  ]);
  await eraseDueAccounts(keeper, new Date());

  expect(failures).toEqual([boardFailed()]);
  expect(await exists('account', person)).toBe(false);
  expect(await exists('board', personalBoard)).toBe(false);
});

it('with a former owner nobody has deleted should leave the account alone', async () => {
  const { failures } = await replayRecords(owner, [moved(randomUUID(), null)]);

  expect(failures).toEqual([boardFailed()]);
  expect(await isLockedOnly()).toBe(false);
});
