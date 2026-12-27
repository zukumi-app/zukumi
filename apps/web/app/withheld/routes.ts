import { withheldListSchema, type Id, type WithheldList } from '@zukumi/model';
import { command, request } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

/** The contents of a frame, or a single object. */
export interface Hideable {
  readonly type: 'frame' | 'object';
  readonly id: Id;
}

/** Empty for everybody who may see nothing of it. */
export function loadWithheld(board: Id): Promise<WithheldList> {
  return request(withheldListSchema, `/api/boards/${board}/withheld`);
}

export async function hide(board: Id, what: Hideable): Promise<void> {
  await whenSaved(what.id, 'fails');
  return command(pathOf(board, what, 'hide'), { method: 'POST' });
}

export function show(board: Id, what: Hideable): Promise<void> {
  return command(pathOf(board, what, 'show'), { method: 'POST' });
}

function pathOf(board: Id, { type, id }: Hideable, action: 'hide' | 'show'): string {
  return `/api/boards/${board}/${type}s/${id}/${action}`;
}
