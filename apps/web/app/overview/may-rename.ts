import { can } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';

/** Whoever may edit the board, but not the administration during a visit. */
export function mayRename({ right, isVisit }: Pick<BoardSummary, 'right' | 'isVisit'>): boolean {
  return can(right, 'change_board') && !isVisit;
}
