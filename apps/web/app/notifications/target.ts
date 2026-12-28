import type { Notification } from '@zukumi/model/service';
import { objectPath } from '../board/opening';
import { commentPath } from '../comments/thread-link';
import { reportsPath } from '../reports/report-link';

/** Where the notification leads: to the team, the reports, the comment, the object or the board. */
export function targetOf({
  kind,
  board,
  target,
  teamWithoutOwner,
}: Pick<Notification, 'kind' | 'board' | 'target' | 'teamWithoutOwner'>): string {
  if (teamWithoutOwner !== undefined) return `/teams/${teamWithoutOwner}`;
  if (kind === 'reported') return reportsPath(board.id);
  if (target.thread !== undefined) return commentPath(board.id, target.thread);
  return target.object === undefined ? `/boards/${board.id}` : objectPath(board.id, target.object);
}
