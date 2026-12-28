import { mayExport, type Right } from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';

/**
 * Whether somebody with this right is offered to take the contents along as a file. Never during a
 * visit, for which the administration has given a reason: it may look, but take nothing with it.
 */
export function isExportOffered(
  right: Right,
  { exportRight, isVisit }: Pick<BoardDetails, 'exportRight' | 'isVisit'>,
): boolean {
  return !isVisit && mayExport(right, exportRight);
}
