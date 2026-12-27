import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { startPlaces } from './start-places';

const view = { center: { x: 0, y: 0 }, zoom: 2 };
const canvas = { width: 800, height: 600 };

const frame = boardObject('frame', {}, { id: 'frame', text: ' Ideas ' });
const other = boardObject('frame', {}, { id: 'other' });
const note = boardObject('note', {}, { id: 'note' });

function places() {
  const objects = new Map<string, BoardObject>(
    [frame, other, note].map((object) => [object.id, object]),
  );
  const document = {
    size: objects.size,
    get: (id: string) => objects.get(id),
    ids: () => objects.keys(),
  };
  return startPlaces(document, view, canvas);
}

it('with frames on the board should offer each of them by its title', () => {
  expect(places().frames).toEqual([
    { id: 'frame', title: 'Ideas' },
    { id: 'other', title: '' },
  ]);
});

it('with a view of the board should offer the visible part', () => {
  expect(places().view).toEqual({ x: -200, y: -150, width: 400, height: 300 });
});
