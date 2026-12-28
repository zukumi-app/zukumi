import { isGuest, mayExport } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';
import { currentMe } from '~/session/session';

/**
 * A copy takes the whole board along, so it needs the right to export. Guests own no boards, and the
 * administration takes nothing along from a visit.
 */
export function mayCopy({
  isVisit,
  right,
  exportRight,
}: Pick<BoardSummary, 'isVisit' | 'right' | 'exportRight'>): boolean {
  const role = currentMe.value?.role;
  return role !== undefined && !isGuest(role) && !isVisit && mayExport(right, exportRight);
}
