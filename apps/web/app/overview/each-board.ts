import type { BoardSummary } from '@zukumi/model/service';
import { ApiError, failureCode } from '../api/request';
import { rememberPerson } from '../session/same-person';
import type { Boards } from './board-list';

export interface Outcome {
  /** Those it was not done with. */
  readonly left: Boards;
  /** Why it stopped before the end, `null` if every board had its turn. */
  readonly reason: unknown;
}

/** Hears how many boards had their turn. */
export type Tell = (done: number) => void;

/** Concerns only this board, so the next one may still work. */
function isAboutBoard(error: unknown): boolean {
  return ['forbidden', 'not_found'].includes(failureCode(error));
}

/**
 * One board after the other. A board that is refused does not keep the others from it, but without a
 * connection every further one would only take its time to fail as well. Nobody carries on in the name
 * of somebody who has signed in meanwhile.
 */
export async function eachBoard(
  boards: Boards,
  work: (board: BoardSummary) => Promise<unknown>,
  tell?: Tell,
): Promise<Outcome> {
  const refused: BoardSummary[] = [];
  const isSamePerson = rememberPerson();
  for (const [index, board] of boards.entries()) {
    if (!isSamePerson()) {
      return { left: [...refused, ...boards.slice(index)], reason: new ApiError('signed_out') };
    }
    try {
      await work(board);
    } catch (error) {
      if (!isAboutBoard(error))
        return { left: [...refused, ...boards.slice(index)], reason: error };
      refused.push(board);
    }
    tell?.(index + 1);
  }
  return { left: refused, reason: null };
}
