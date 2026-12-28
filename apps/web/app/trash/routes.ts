import type { Id } from '@zukumi/model';
import { trashPageSchema, type TrashedBoard } from '@zukumi/model/service';
import { command, request } from '../api/request';
import { collect, withCursor } from '../api/routes';

export function loadTrash(): Promise<TrashedBoard[]> {
  return collect((cursor) => request(trashPageSchema, withCursor('/api/trash', cursor)));
}

/** The name makes sure that exactly the board is deleted which the person has seen. */
export function eraseBoard(board: Id, name: string): Promise<void> {
  return command(`/api/boards/${board}/erase`, { method: 'POST', body: { name } });
}
