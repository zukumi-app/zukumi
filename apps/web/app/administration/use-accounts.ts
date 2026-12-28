import { foldText, type Id, type Role } from '@zukumi/model';
import type { AccountRow } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { failureCode } from '../api/request';
import * as routes from './routes';

export type AccountList =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly accounts: readonly AccountRow[] }
  | { readonly state: 'failed'; readonly error: unknown };

/** All changes report a failure to the caller. */
export interface AccountsState {
  readonly list: Readonly<ShallowRef<AccountList>>;
  readonly load: () => Promise<void>;
  readonly changeRole: (account: AccountRow, role: Role) => Promise<void>;
  readonly block: (account: AccountRow) => Promise<void>;
  readonly unblock: (account: AccountRow) => Promise<void>;
  /** Refused if others use another number of the boards by now. */
  readonly orderDeletion: (account: AccountRow, boardsUsedByOthers: number) => Promise<void>;
  readonly cancelDeletion: (account: AccountRow) => Promise<void>;
}

type Change = (account: AccountRow, send: () => Promise<Partial<AccountRow>>) => Promise<void>;

/** What the server is asked for, and what the row shows afterwards. */
function changesOf(change: Change): Omit<AccountsState, 'list' | 'load'> {
  return {
    changeRole: (account, role) =>
      change(account, async () => {
        await routes.changeRole(account.person.id, role);
        return { role };
      }),
    block: (account) =>
      change(account, async () => {
        await routes.blockAccount(account.person.id);
        return { state: 'blocked' };
      }),
    unblock: (account) =>
      change(account, async () => {
        await routes.unblockAccount(account.person.id);
        return { state: 'active', isBlockedForLong: false };
      }),
    orderDeletion: (account, boardsUsedByOthers) =>
      change(account, async () => {
        const { deletionAt } = await routes.orderDeletion(account.person.id, {
          boardsUsedByOthers,
        });
        return { state: 'deleting', deletionAt };
      }),
    cancelDeletion: (account) =>
      change(account, async () => {
        await routes.cancelDeletion(account.person.id);
        return { state: 'blocked', deletionAt: null };
      }),
  };
}

export function useAccounts(): AccountsState {
  const list = shallowRef<AccountList>({ state: 'loading' });
  /** Saved since the newest request for the list began. Its answer may not know it yet. */
  const confirmed = new Map<Id, Partial<AccountRow>>();
  let reads = 0;

  function show(accounts: readonly AccountRow[]): void {
    const rows = accounts.map((row) => ({ ...row, ...confirmed.get(row.person.id) }));
    list.value = { state: 'ready', accounts: rows };
  }

  async function read(showsPages: boolean): Promise<void> {
    confirmed.clear();
    reads += 1;
    const own = reads;
    const showNewest = (accounts: readonly AccountRow[]): void => {
      if (own === reads) show(accounts);
    };
    try {
      showNewest(await routes.loadAccounts(showsPages ? showNewest : undefined));
    } catch (error) {
      if (own === reads) list.value = { state: 'failed', error };
    }
  }

  async function change(
    account: AccountRow,
    send: () => Promise<Partial<AccountRow>>,
  ): Promise<void> {
    try {
      const changed = await send();
      const { id } = account.person;
      // Another change of the same account may have been saved meanwhile.
      confirmed.set(id, { ...confirmed.get(id), ...changed });
      if (list.value.state === 'ready') show(list.value.accounts);
    } catch (error) {
      // Somebody else was faster, so the list is out of date.
      if (['not_found', 'invalid_request'].includes(failureCode(error))) await read(false);
      throw error;
    }
  }

  return {
    list,
    load: async () => {
      list.value = { state: 'loading' };
      await read(true);
    },
    ...changesOf(change),
  };
}

/** Finds a part of the name or of the address, whatever the case and the accents. */
export function findAccounts(accounts: readonly AccountRow[], search: string): AccountRow[] {
  const wanted = foldText(search.trim()).folded;
  return accounts.filter(({ person, email }) =>
    [person.name, email].some((field) => field !== null && foldText(field).folded.includes(wanted)),
  );
}
