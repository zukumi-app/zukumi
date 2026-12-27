import type { Operation } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { TestDocument, testObject } from '../test-support.ts';
import { withHolders } from './saving.ts';

const frame = testObject('frame', 'frame', { x: 0, y: 0, width: 1000, height: 600 });
const height = (): undefined => undefined;

const moveTo = (object: string, x: number, y: number): Operation => ({
  op: 'set',
  object,
  props: { x, y },
});

describe('frames and what lies in them', () => {
  it('OBJ-05, ZFL-10 AK4: with an object moved into a frame should save both in one change', () => {
    const document = new TestDocument(frame, testObject('a', 'note', { x: 2000 }));

    const operations = withHolders([moveTo('a', 100, 100)], document, height);

    expect(operations).toEqual([
      { op: 'set', object: 'a', props: { x: 100, y: 100, parent: 'frame' } },
    ]);
  });

  it('OBJ-05: with an object moved out of its frame should set it free', () => {
    const document = new TestDocument(frame, testObject('a', 'note', { parent: 'frame' }));

    const operations = withHolders([moveTo('a', 2000, 0)], document, height);

    expect(operations).toEqual([
      { op: 'set', object: 'a', props: { x: 2000, y: 0, parent: null } },
    ]);
  });

  it('OBJ-05: with a frame made larger should take in what lies within now', () => {
    const document = new TestDocument(frame, testObject('a', 'note', { x: 1100 }));
    const resize: Operation = { op: 'set', object: 'frame', props: { width: 1500 } };

    const operations = withHolders([resize], document, height);

    expect(operations).toEqual([resize, { op: 'set', object: 'a', props: { parent: 'frame' } }]);
  });

  it('OBJ-05, ZFL-10 AK4: with a new object in a frame should create it there', () => {
    const { props } = testObject('n', 'note', { x: 10, y: 10 });
    const create = { op: 'create', object: 'n', kind: 'note', props } as Operation;

    const [operation] = withHolders([create], new TestDocument(frame), height);

    expect(operation).toMatchObject({ op: 'create', props: { parent: 'frame' } });
  });

  it('with no frame around should leave the change as it is', () => {
    const document = new TestDocument(testObject('a', 'note'));
    const operations = [moveTo('a', 5, 5)];

    expect(withHolders(operations, document, height)).toEqual(operations);
  });
});
