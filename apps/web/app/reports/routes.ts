import type { Id } from '@zukumi/model';
import { boardReportsSchema, type BoardReports, type Report } from '@zukumi/model/service';
import { command, request } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

const root = (board: Id) => `/api/boards/${board}/reports`;

export async function loadReports(board: Id): Promise<BoardReports['reports']> {
  return (await request(boardReportsSchema, root(board))).reports;
}

export async function sendReport(board: Id, reported: Report): Promise<void> {
  if ('object' in reported) await whenSaved(reported.object, 'fails');
  return command(root(board), { method: 'POST', body: reported });
}

export function resolveReport(board: Id, report: Id): Promise<void> {
  return command(`${root(board)}/${report}`, { method: 'DELETE' });
}
