import type { Id } from '@zukumi/model';
import { accountDeletion, belongingsSchema, type DeletionOrder } from '@zukumi/model/service';
import type { Answer, Client } from './client.ts';

const isOfferedByDefault = accountDeletion.isOffered;

/** Turns the switch in the code, for what happens once accounts are really deleted. */
export function offerDeletion(isOffered: boolean): void {
  Object.assign(accountDeletion, { isOffered });
}

export function resetDeletionOffer(): void {
  offerDeletion(isOfferedByDefault);
}

const pathOf = (account: Id): string => `/api/organization/accounts/${account}`;

/** What somebody confirms who has read the dialog. */
export async function confirmedOrder(client: Client, account: Id): Promise<DeletionOrder> {
  const { boardsUsedByOthers } = await client.get(
    `${pathOf(account)}/belongings`,
    belongingsSchema,
  );
  return { boardsUsedByOthers };
}

export async function orderDeletion(client: Client, account: Id): Promise<Answer> {
  const body = await confirmedOrder(client, account);
  return client.request('POST', `${pathOf(account)}/deletion`, { body });
}
