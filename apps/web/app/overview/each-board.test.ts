import type { BoardSummary } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { signedIn, somebody } from '../session/test-support';
import { eachBoard } from './each-board';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

function board(id: string): BoardSummary {
  return {
    id,
    name: id,
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    right: 'full',
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: null,
    present: [],
  };
}

const boards = [board('a'), board('b'), board('c')];
const work = vi.fn<(board: BoardSummary) => Promise<void>>();

beforeEach(() => {
  work.mockReset().mockResolvedValue();
  signedIn.value = somebody('mira');
});

it('BRD-04 AK5: with a board refused should go on with the others', async () => {
  work.mockRejectedValueOnce(new ApiError('forbidden'));

  const outcome = await eachBoard(boards, work);

  expect(outcome).toEqual({ left: [boards[0]], reason: null });
  expect(work).toHaveBeenCalledTimes(3);
});

it('BRD-04 AK5: with the server away should stop and name all that are left', async () => {
  const error = new ApiError('unavailable');
  work.mockResolvedValueOnce(undefined).mockRejectedValue(error);

  const outcome = await eachBoard(boards, work);

  expect(outcome).toEqual({ left: boards.slice(1), reason: error });
  expect(work).toHaveBeenCalledTimes(2);
});

it('BRD-04: with somebody else signed in meanwhile should not go on in their name', async () => {
  work.mockImplementationOnce(() => {
    signedIn.value = somebody('aylin');
    return Promise.resolve();
  });

  const outcome = await eachBoard(boards, work);

  expect(work).toHaveBeenCalledOnce();
  expect(outcome).toMatchObject({ left: boards.slice(1), reason: { code: 'signed_out' } });
});
