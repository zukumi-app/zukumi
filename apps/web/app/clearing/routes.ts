import type { Id } from '@zukumi/model';
import { clearedReactionsSchema } from '@zukumi/model/service';
import { command, request } from '../api/request';

const root = (board: Id) => `/api/boards/${board}/reactions/clear`;

/**
 * Hides the reactions of everybody. Answers with what brings them back. With a step that has been undone,
 * only the reactions it brought back are hidden again.
 */
export async function clearReactions(
  board: Id,
  objects: readonly Id[],
  repeated?: Id,
): Promise<Id> {
  const body = { objects, ...(repeated !== undefined && { repeated }) };
  const options = { method: 'POST', body } as const;
  return (await request(clearedReactionsSchema, root(board), options)).id;
}

export function restoreReactions(board: Id, step: Id): Promise<void> {
  return command(`${root(board)}/${step}`, { method: 'DELETE' });
}
