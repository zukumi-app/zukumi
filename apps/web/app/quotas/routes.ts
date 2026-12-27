import { boardUsageSchema, type BoardUsage, type Id } from '@zukumi/model';
import { request } from '../api/request';

export function loadBoardUsage(board: Id): Promise<BoardUsage> {
  return request(boardUsageSchema, `/api/boards/${board}/usage`);
}
