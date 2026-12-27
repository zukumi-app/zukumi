import type { Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import {
  contentOf,
  framesInOrder,
  indexAt,
  moveFrame,
  withNewRanks,
  type Frame,
} from './frame-order';

const frame = (id: string, position: string) => boardObject('frame', { position }, { id }) as Frame;
const frames = [frame('a', 'V00000'), frame('b', 'V00002'), frame('c', 'V00004')];

/** Order of the frames after the operations. */
function orderAfter(all: readonly Frame[], operations: readonly Operation[]): string[] {
  const changed = all.map((one) => {
    const operation = operations.find(({ object }) => object === one.id);
    return operation?.op === 'set'
      ? ({ ...one, props: { ...one.props, ...operation.props } } as Frame)
      : one;
  });
  return framesInOrder(changed).map(({ id }) => id);
}

it('OBJ-05 AK2: with other objects on the board should list only frames, by rank', () => {
  const objects = [frames[2], boardObject('note'), frames[0], frames[1]].filter(
    (object) => object !== undefined,
  );

  expect(framesInOrder(objects).map(({ id }) => id)).toEqual(['a', 'b', 'c']);
});

it.each([
  [0, 1, ['b', 'a', 'c']],
  [0, 2, ['b', 'c', 'a']],
  [2, 0, ['c', 'a', 'b']],
  [1, 9, ['a', 'c', 'b']],
])('OBJ-05 AK2: with frame %i moved to %i should change only its rank', (from, to, order) => {
  const operations = moveFrame(frames, from, to);

  expect(operations).toHaveLength(1);
  expect(orderAfter(frames, operations)).toEqual(order);
});

it('OBJ-05 AK2: with a frame moved to where it is should change nothing', () => {
  expect(moveFrame(frames, 0, -1)).toEqual([]);
  expect(moveFrame(frames, 1, 1)).toEqual([]);
});

it('OBJ-05 AK2: with equal ranks from two people should give all of them new ones', () => {
  const equal = [frame('a', 'V00000'), frame('b', 'V00000'), frame('c', 'V00000')];

  expect(orderAfter(equal, moveFrame(equal, 2, 1))).toEqual(['a', 'c', 'b']);
});

it('OBJ-05 AK2: with new frames should put them last, in the order they bring along', () => {
  const create = (object: string, position: string): Operation => {
    const { props } = frame(object, position);
    return { op: 'create', object, kind: 'frame', props } as Operation;
  };

  const operations = withNewRanks([create('y', 'V2'), create('x', 'V1')], () => frames);

  const added = operations.map((operation) =>
    operation.op === 'create'
      ? frame(operation.object, (operation.props as { position: string }).position)
      : frame('none', ''),
  );
  expect(framesInOrder([...added, ...frames]).map(({ id }) => id)).toEqual([
    'a',
    'b',
    'c',
    'x',
    'y',
  ]);
});

it('OBJ-05 AK2: with nothing but other objects should leave the operations alone', () => {
  const operations: Operation[] = [{ op: 'delete', object: 'a' }];

  expect(withNewRanks(operations, () => frames)).toBe(operations);
});

it('with a frame in a frame should also find what the inner one holds', () => {
  const inner = boardObject('frame', { parent: 'a' }, { id: 'inner' });
  const note = boardObject('note', { parent: 'inner' }, { id: 'note' });
  const byHolder = Map.groupBy([inner, note], ({ props }) => props.parent);

  expect(contentOf('a', byHolder).map(({ id }) => id)).toEqual(['inner', 'note']);
});

it.each([
  [0, 0],
  [60, 1],
  [500, 2],
])('OBJ-05 AK2: with something let go at %i should land at place %i', (y, index) => {
  const boxes = [
    { top: 0, height: 100 },
    { top: 110, height: 100 },
  ];

  expect(indexAt(y, boxes)).toBe(index);
});
