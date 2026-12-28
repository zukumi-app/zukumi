import { beforeEach, expect, it, vi } from 'vitest';
import { loadPreview } from '../api/board-preview';
import { boardObject } from '../board/test-support';
import { loadPicture } from './picture';

vi.mock(import('../api/board-preview'));

beforeEach(() => {
  vi.resetAllMocks();
});

it('BRD-01 AK2: with shapes and notes should give only the shapes an outline', async () => {
  vi.mocked(loadPreview).mockResolvedValue([boardObject('shape'), boardObject('note')]);

  const picture = await loadPicture('board');

  expect(picture?.items.map(({ kind, outline }) => [kind, outline !== null])).toEqual([
    ['shape', true],
    ['note', false],
  ]);
  expect(picture?.viewBox.split(' ')).toHaveLength(4);
});

it('with nothing on the board should answer that there is no picture', async () => {
  vi.mocked(loadPreview).mockResolvedValue([]);

  expect(await loadPicture('board')).toBeNull();
});
