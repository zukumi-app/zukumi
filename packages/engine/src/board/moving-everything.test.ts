import type { BoardObject, Id } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { withHolders } from './saving.ts';
import { setUp } from './test-support.ts';

/** A frame within a frame, with a note in the inner one, and a connector between two of them. */
const plan = [
  testObject('outer', 'frame', { x: -450, y: -280, width: 400, height: 400, order: 'V00001' }),
  testObject('inner', 'frame', {
    ...{ x: -430, y: -260, width: 300, height: 300 },
    ...{ parent: 'outer', order: 'V00002' },
  }),
  testObject('note', 'note', { x: -400, y: -200, parent: 'inner', order: 'V00003' }),
  testObject('line', 'connector', {
    start: { object: 'note', anchor: null, x: 0, y: 0 },
    end: { object: 'a', anchor: null, x: 0, y: 0 },
    order: 'V00004',
  }),
];

/** Takes the objects by the note 'a', whose corner is in the middle of the canvas. */
function drag(ids: readonly Id[], objects: readonly BoardObject[]) {
  const board = setUp(...objects);
  board.selection.set(ids, 'keyboard');
  board.send('pointerdown', 600, 400);
  board.send('pointermove', 620, 420);
  board.send('pointermove', 670, 435);
  board.send('pointerup', 670, 435);
  const [change] = board.intents;
  if (change?.type !== 'commit') throw new Error('Nothing was saved');
  return { ...board, operations: change.operations };
}

describe('with everything on the board moved at once', () => {
  it('Q-02, ZFL-05: should move each object and leave it in its frame', () => {
    const { operations } = drag(['a', 'outer', 'inner', 'note', 'line'], plan);

    // The connector follows its ends by itself.
    expect(operations.map(({ object }) => object).sort()).toEqual(['a', 'inner', 'note', 'outer']);
    expect(operations.filter((each) => 'props' in each && 'parent' in each.props)).toEqual([]);
  });

  it('Q-02: should save the same as if the frames had been looked for', () => {
    const { document, operations } = drag(['a', 'outer', 'inner', 'note', 'line'], plan);

    // The document is still as it was before, because nobody has saved the change.
    expect(withHolders(operations, document, () => undefined)).toEqual(operations);
  });
});

it('OBJ-05: with only one object staying behind should still take it into the frame that comes to it', () => {
  const left = testObject('left', 'shape', {
    ...{ x: -40, y: -200, width: 40, height: 40 },
    ...{ locked: true, order: 'V00005' },
  });

  const { operations } = drag(['a', 'outer', 'inner', 'note', 'line'], [...plan, left]);

  expect(operations).toContainEqual({ op: 'set', object: 'left', props: { parent: 'outer' } });
});
