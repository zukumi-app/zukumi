import type { Id } from '@zukumi/model';
import { belongingsSchema, type DeletionOrder } from '@zukumi/model/service';
import type { Answer, Client } from './client.ts';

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
