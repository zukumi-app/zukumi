import type { Id } from '@zukumi/model';
import { boardUsageSchema, type BoardUsage } from '@zukumi/model/service';
import { request } from '../api/request';

export function loadBoardUsage(board: Id): Promise<BoardUsage> {
  return request(boardUsageSchema, `/api/boards/${board}/usage`);
}
