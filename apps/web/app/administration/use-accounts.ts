import { foldText, type AccountRow, type Role } from '@zukumi/model';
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
  load(): Promise<void>;
  changeRole(account: AccountRow, role: Role): Promise<void>;
  block(account: AccountRow): Promise<void>;
  unblock(account: AccountRow): Promise<void>;
  /** Refused if others use another number of the boards by now. */
  orderDeletion(account: AccountRow, boardsUsedByOthers: number): Promise<void>;
  cancelDeletion(account: AccountRow): Promise<void>;
}

export function useAccounts(): AccountsState {
  const list = shallowRef<AccountList>({ state: 'loading' });

  function show(accounts: readonly AccountRow[]): void {
    list.value = { state: 'ready', accounts };
  }

  async function read(onPage?: typeof show): Promise<void> {
    try {
      show(await routes.loadAccounts(onPage));
    } catch (error) {
      list.value = { state: 'failed', error };
    }
  }

  async function change(
    account: AccountRow,
    send: () => Promise<Partial<AccountRow>>,
  ): Promise<void> {
    try {
      const changed = { ...account, ...(await send()) };
      if (list.value.state !== 'ready') return;
      show(list.value.accounts.map((row) => (row.person.id === account.person.id ? changed : row)));
    } catch (error) {
      // Somebody else was faster, so the list is out of date.
      if (['not_found', 'invalid_request'].includes(failureCode(error))) await read();
      throw error;
    }
  }

  return {
    list,
    load: async () => {
      list.value = { state: 'loading' };
      await read(show);
    },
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

/** Finds a part of the name or of the address, whatever the case and the accents. */
export function findAccounts(accounts: readonly AccountRow[], search: string): AccountRow[] {
  const wanted = foldText(search.trim()).folded;
  return accounts.filter(({ person, email }) =>
    [person.name, email].some((field) => field !== null && foldText(field).folded.includes(wanted)),
  );
}
