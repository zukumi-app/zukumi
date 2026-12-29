import type { TrashedBoard } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { restoreFromTrash } from '../api/routes';
import * as routes from './routes';
import { useTrash, type TrashState } from './use-trash';

vi.mock('../api/routes');
vi.mock('./routes');

function trashed(id: string): TrashedBoard {
  return {
    id,
    name: `Board ${id}`,
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    trashedAt: '2026-12-20T10:00:00.000Z',
    deletionAt: '2027-01-19T10:00:00.000Z',
    isErasing: false,
  };
}
const first = trashed('1');
const second = trashed('2');

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(routes.loadTrash).mockResolvedValue([first, second]);
});

async function loaded(): Promise<TrashState> {
  const trash = useTrash();
  await trash.load();
  return trash;
}

const boardsOf = ({ list }: TrashState) =>
  list.value.state === 'ready' ? list.value.boards : list.value.state;

it('BRD-05 AK1: with a board restored should take it off the list', async () => {
  const trash = await loaded();

  await trash.restore(first);

  expect(restoreFromTrash).toHaveBeenCalledExactlyOnceWith(first.id);
  expect(boardsOf(trash)).toEqual([second]);
});

it('BRD-05 AK3: with a board deleted for good should send what was confirmed and show the progress', async () => {
  const trash = await loaded();

  await trash.erase(first);

  expect(routes.eraseBoard).toHaveBeenCalledExactlyOnceWith(first);
  expect(boardsOf(trash)).toEqual([{ ...first, isErasing: true }, second]);
});

it('BRD-05 AK3: with a refused deletion should leave the board as it was', async () => {
  vi.mocked(routes.eraseBoard).mockRejectedValue(new ApiError('forbidden'));
  const trash = await loaded();

  const erase = trash.erase(first);

  await expect(erase).rejects.toThrow('forbidden');
  expect(boardsOf(trash)).toEqual([first, second]);
});

it.each(['version_mismatch', 'not_found'] as const)(
  'BRD-05 AK3: with a deletion refused with "%s" should show what is in the trash now',
  async (code) => {
    vi.mocked(routes.eraseBoard).mockRejectedValue(new ApiError(code));
    const trash = await loaded();
    const again = { ...first, trashedAt: '2026-12-21T10:00:00.000Z' };
    vi.mocked(routes.loadTrash).mockResolvedValue([again, second]);

    const erase = trash.erase(first);

    await expect(erase).rejects.toThrow(code);
    expect(boardsOf(trash)).toEqual([again, second]);
  },
);
