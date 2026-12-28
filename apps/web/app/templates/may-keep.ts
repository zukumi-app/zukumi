import { can, isGuest, type Right } from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';
import { currentMe } from '~/session/session';

/** Whether the person may save the board as a template. Never what the administration only visits. */
export function mayKeepAsTemplate(
  { isVisit }: Pick<BoardDetails, 'isVisit'>,
  right: Right,
): boolean {
  const role = currentMe.value?.role;
  return can(right, 'save_template') && role !== undefined && !isGuest(role) && !isVisit;
}
