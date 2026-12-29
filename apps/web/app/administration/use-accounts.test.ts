import type { AccountRow } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from './routes';
import { findAccounts, useAccounts, type AccountsState } from './use-accounts';

vi.mock('./routes');

function account(id: string, name: string, more: Partial<AccountRow> = {}): AccountRow {
  return {
    person: { id, name, color: 'ocean', label: null },
    email: `${name.toLowerCase()}@example.org`,
    role: 'member',
    state: 'active',
    deletionAt: null,
    isBlockedForLong: false,
    hasProvidedAdmins: false,
    comesFromProvider: false,
    ...more,
  };
}

const jonas = account('1', 'Jonas');
const zoe = account('2', 'Zoë', { email: null });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(routes.loadAccounts).mockResolvedValue([jonas, zoe]);
});

async function loaded(): Promise<AccountsState> {
  const accounts = useAccounts();
  await accounts.load();
  return accounts;
}

const rowsOf = ({ list }: AccountsState) =>
  list.value.state === 'ready' ? list.value.accounts : list.value.state;

it('VWC-03 AK1: with an account blocked should show it as blocked', async () => {
  const accounts = await loaded();

  await accounts.block(jonas);

  expect(routes.blockAccount).toHaveBeenCalledExactlyOnceWith(jonas.person.id);
  expect(rowsOf(accounts)).toEqual([{ ...jonas, state: 'blocked' }, zoe]);
});

it('VWC-04 AK3: with a deletion ordered should show the time the server names', async () => {
  const deletionAt = '2026-12-24T12:00:00.000Z';
  vi.mocked(routes.orderDeletion).mockResolvedValue({ deletionAt });
  const accounts = await loaded();

  await accounts.orderDeletion(jonas, 2);

  expect(routes.orderDeletion).toHaveBeenCalledWith(jonas.person.id, { boardsUsedByOthers: 2 });
  expect(rowsOf(accounts)).toEqual([{ ...jonas, state: 'deleting', deletionAt }, zoe]);
});

it('VWC-04 AK3: with a deletion taken back should leave the account blocked', async () => {
  const leaving = account('1', 'Jonas', {
    state: 'deleting',
    deletionAt: '2026-12-24T12:00:00.000Z',
  });
  vi.mocked(routes.loadAccounts).mockResolvedValue([leaving]);
  const accounts = await loaded();

  await accounts.cancelDeletion(leaving);

  expect(rowsOf(accounts)).toEqual([{ ...leaving, state: 'blocked', deletionAt: null }]);
});

it('VWC-03 AK3: with the last owner should report the refusal and change nothing', async () => {
  vi.mocked(routes.changeRole).mockRejectedValue(new ApiError('last_owner'));
  const accounts = await loaded();

  const change = accounts.changeRole(jonas, 'guest');

  await expect(change).rejects.toThrow('last_owner');
  expect(rowsOf(accounts)).toEqual([jonas, zoe]);
});

it('VWC-03 AK3: with another role given should show it', async () => {
  const accounts = await loaded();

  await accounts.changeRole(jonas, 'admin');

  expect(routes.changeRole).toHaveBeenCalledExactlyOnceWith(jonas.person.id, 'admin');
  expect(rowsOf(accounts)).toEqual([{ ...jonas, role: 'admin' }, zoe]);
});

it('VWC-03 AK1, AK3: with an account blocked while its role is being saved should show both', async () => {
  const accounts = await loaded();
  const saved = Promise.withResolvers<undefined>();
  vi.mocked(routes.changeRole).mockReturnValue(saved.promise);
  const change = accounts.changeRole(jonas, 'admin');
  await accounts.block(jonas);

  saved.resolve(undefined);
  await change;

  expect(rowsOf(accounts)).toEqual([{ ...jonas, role: 'admin', state: 'blocked' }, zoe]);
});

it('VWC-03 AK1: with a block of long ago lifted should no longer ask for a decision', async () => {
  const blocked = account('1', 'Jonas', { state: 'blocked', isBlockedForLong: true });
  vi.mocked(routes.loadAccounts).mockResolvedValue([blocked]);
  const accounts = await loaded();

  await accounts.unblock(blocked);

  expect(rowsOf(accounts)).toEqual([{ ...blocked, state: 'active', isBlockedForLong: false }]);
});

it('VWC-03 AK1: with the list being loaded again meanwhile should leave it to that', async () => {
  const accounts = await loaded();
  const blocked = Promise.withResolvers<undefined>();
  vi.mocked(routes.blockAccount).mockReturnValue(blocked.promise);
  const block = accounts.block(jonas);
  vi.mocked(routes.loadAccounts).mockReturnValue(Promise.withResolvers<never>().promise);
  void accounts.load();

  blocked.resolve(undefined);
  await block;

  expect(rowsOf(accounts)).toBe('loading');
});

it('VWC-04: with an account that is already gone should load the list again', async () => {
  const accounts = await loaded();
  vi.mocked(routes.unblockAccount).mockRejectedValue(new ApiError('not_found'));
  vi.mocked(routes.loadAccounts).mockResolvedValue([zoe]);

  const change = accounts.unblock(jonas);

  await expect(change).rejects.toThrow('not_found');
  expect(rowsOf(accounts)).toEqual([zoe]);
});

it('with a list that cannot be loaded should keep the cause', async () => {
  const error = new ApiError('offline');
  vi.mocked(routes.loadAccounts).mockRejectedValue(error);

  const accounts = await loaded();

  expect(accounts.list.value).toEqual({ state: 'failed', error });
});

it.each([
  ['zoe', [zoe]],
  ['EXAMPLE.org', [jonas]],
  [' ', [jonas, zoe]],
  ['nobody', []],
])('VWC-03: with "%s" searched should find the right accounts', (search, expected) => {
  expect(findAccounts([jonas, zoe], search)).toEqual(expected);
});

it('VWC-03 AK1: with an account blocked while further pages load should keep it blocked', async () => {
  const rest = Promise.withResolvers<AccountRow[]>();
  vi.mocked(routes.loadAccounts).mockImplementation((onPage) => {
    onPage?.([jonas]);
    return rest.promise;
  });
  const accounts = useAccounts();
  const loading = accounts.load();
  await accounts.block(jonas);

  rest.resolve([jonas, zoe]);
  await loading;

  expect(rowsOf(accounts)).toEqual([{ ...jonas, state: 'blocked' }, zoe]);
});

it('with the list loaded again meanwhile should ignore the older answer', async () => {
  const older = Promise.withResolvers<AccountRow[]>();
  const newer = { ...jonas, role: 'admin' } as const;
  vi.mocked(routes.loadAccounts)
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce([newer, zoe]);
  const accounts = useAccounts();
  const loading = accounts.load();
  await accounts.load();

  older.resolve([jonas, zoe]);
  await loading;

  expect(rowsOf(accounts)).toEqual([newer, zoe]);
});
