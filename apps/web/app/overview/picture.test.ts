import { beforeEach, expect, it, vi } from 'vitest';
import { loadPreview } from '../api/board-preview';
import { boardObject } from '../board/test-support';
import { loadPicture, pictureOf } from './picture';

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

it('with no part given should show everything without reading a line more often', () => {
  const stroke = boardObject('stroke');
  const readPoints = vi.fn(() => stroke.props.points);
  const props = Object.defineProperty({ ...stroke.props }, 'points', { get: readPoints });

  pictureOf([{ ...stroke, props }], { x: 0, y: 0, width: 900, height: 540 });
  const usual = readPoints.mock.calls.length;

  const picture = pictureOf([{ ...stroke, props }]);

  expect(readPoints).toHaveBeenCalledTimes(2 * usual);
  expect(picture.items).toHaveLength(1);
  expect(picture.viewBox).toMatch(/ 900 540$/);
});
