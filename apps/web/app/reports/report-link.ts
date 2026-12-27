import type { Id } from '@zukumi/model';

/** At the end of an address, it opens the list of reports. */
export const reportsMark = '#reports';

export function reportsPath(board: Id): string {
  return `/boards/${board}${reportsMark}`;
}
