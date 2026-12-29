import { trashPageSchema, type TrashedBoard } from '@zukumi/model/service';
import { command, request } from '../api/request';
import { collect, withCursor } from '../api/routes';

export function loadTrash(): Promise<TrashedBoard[]> {
  return collect((cursor) => request(trashPageSchema, withCursor('/api/trash', cursor)));
}

/** Name and time make sure that exactly the board is deleted which the person has seen. */
export function eraseBoard({ id, name, trashedAt }: TrashedBoard): Promise<void> {
  return command(`/api/boards/${id}/erase`, { method: 'POST', body: { name, trashedAt } });
}
