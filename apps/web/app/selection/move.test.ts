import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { besideOffset, moveObjects, moveWithContent, sides, unionOf } from './move';

const moved = { x: 0, y: 0, width: 100, height: 50 };
const target = { x: 500, y: 300, width: 200, height: 200 };

it('ZFL-05 AK4: with a neighbour chosen should move next to it without touching it', () => {
  const offsets = sides.map((side) => besideOffset(moved, target, side));

  expect(offsets).toEqual([
    { x: 720, y: 300 },
    { x: 500, y: 520 },
    { x: 380, y: 300 },
    { x: 500, y: 230 },
  ]);
});

it('ZFL-05 AK4: with several objects should move them together', () => {
  const objects = [
    boardObject('note', { x: 0, y: 0 }, { id: 'a' }),
    boardObject('note', { x: 10, y: 5 }, { id: 'b' }),
  ];

  expect(moveObjects(objects, { x: 100, y: -5 })).toEqual([
    { op: 'set', object: 'a', props: { x: 100, y: -5 } },
    { op: 'set', object: 'b', props: { x: 110, y: 0 } },
  ]);
});

it('ZFL-05 AK4: with an object moved out of its frame should no longer belong to it', () => {
  const frame = boardObject('frame', { x: 0, y: 0, width: 400, height: 400 }, { id: 'frame' });
  const note = boardObject('note', { x: 20, y: 20, parent: 'frame' }, { id: 'note' });

  expect(moveWithContent([note], { x: 1000, y: 0 }, viewOf(frame, note))).toEqual([
    { op: 'set', object: 'note', props: { x: 1020, y: 20, parent: null } },
  ]);
});

it('ZFL-05 AK4: with a frame should move what it holds as well', () => {
  const frame = boardObject('frame', { x: 0, y: 0, width: 400, height: 400 }, { id: 'frame' });
  const note = boardObject('note', { x: 20, y: 20, parent: 'frame' }, { id: 'note' });

  expect(moveWithContent([frame], { x: 1000, y: 0 }, viewOf(frame, note))).toEqual([
    { op: 'set', object: 'frame', props: { x: 1000, y: 0 } },
    { op: 'set', object: 'note', props: { x: 1020, y: 20 } },
  ]);
});

it('with nothing to move should change nothing', () => {
  expect(moveObjects([boardObject('note')], { x: 0, y: 0 })).toEqual([]);
  expect(unionOf([])).toBeNull();
});

it('with several areas should span all of them', () => {
  expect(unionOf([moved, target])).toEqual({ x: 0, y: 0, width: 700, height: 500 });
});

it('with no distance should change nothing, whatever the objects hold', () => {
  const note = boardObject('note', {}, { id: 'note' });

  expect(moveWithContent([note], { x: 0, y: 0 }, viewOf(note))).toEqual([]);
});

it('ZFL-05 AK4: with a connector between two objects should leave its ends to them', () => {
  const end = (object: string) => ({ object, anchor: null, x: 0, y: 0 });
  const ends = ['a', 'b'].map((id) => boardObject('note', {}, { id }));
  const line = boardObject('connector', { start: end('a'), end: end('b') }, { id: 'line' });

  expect(moveWithContent([line], { x: 100, y: 0 }, viewOf(...ends, line))).toEqual([]);
});
