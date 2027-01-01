import type { DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { insertLane, lanesTemplate, resizeLane, toLane } from './lanes/lane-operations';
import { touchesProtected } from './protected';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [first, second] = [id(1), id(2)];
const lanes = boardObject('lanes', lanesTemplate([first, second]).props, {
  id: id(10),
});
const place = { x: 200, y: 220, parent: lanes.id, protected: true };
/** Lies in the second lane. */
const note = boardObject('note', place, { id: id(20) });
const objects = new Map([lanes, note].map((each) => [each.id, each]));
const view: DocumentView = {
  size: objects.size,
  get: (key) => objects.get(key),
  ids: () => objects.keys(),
};
const board = { view, heightOf: () => undefined };

it('ZFL-09 AK2: with a protected note behind the lane should tell before it moves along', () => {
  expect(touchesProtected(resizeLane(lanes, first, 260, board), view)).toBe(true);
  expect(touchesProtected(insertLane(lanes, first, id(3), board), view)).toBe(true);
  expect(touchesProtected(toLane(note.id, lanes, first, board), view)).toBe(true);
});

it('ZFL-09 AK2: with nothing protected moving along should leave the lane free to change', () => {
  expect(touchesProtected(resizeLane(lanes, second, 260, board), view)).toBe(false);
});
