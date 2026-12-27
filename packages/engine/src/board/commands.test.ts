import type { Id, Operation, Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { layDownOperations } from './commands.ts';

/** What is saved when a person has dragged objects of a board. */
function layDown(document: TestDocument, ids: Id[], by: Point): Operation[] {
  const scene = new Scene(() => undefined);
  scene.load(document);
  return layDownOperations(scene, document, ids, by);
}

describe('laying down', () => {
  it('ZFL-05 AK2: with a moved object should save its final position', () => {
    const document = new TestDocument(testObject('a', 'note', { x: 10, y: 20 }));

    const operations = layDown(document, ['a'], { x: 5.12345, y: -1 });

    expect(operations).toEqual([{ op: 'set', object: 'a', props: { x: 15.123, y: 19 } }]);
  });

  it('with a note laid on a higher object should put it on top', () => {
    const document = new TestDocument(
      testObject('note', 'note', { order: 'V00001' }),
      testObject('other', 'note', { order: 'V00002', x: 300 }),
      testObject('far', 'note', { order: 'V00003', x: 3000 }),
    );

    const [operation] = layDown(document, ['note'], { x: 200, y: 0 });

    const order = operation?.op === 'set' ? String(operation.props.order) : '';
    expect(order > 'V00002' && order < 'V00003').toBe(true);
  });

  it('with several notes laid on something should keep their order among each other', () => {
    const document = new TestDocument(
      testObject('lower', 'note', { order: 'V00001' }),
      testObject('upper', 'note', { order: 'V00002', x: 50 }),
      testObject('other', 'note', { order: 'V00003', x: 600 }),
    );

    const orders = layDown(document, ['upper', 'lower'], { x: 500, y: 0 }).map((operation) =>
      operation.op === 'set' ? [operation.object, String(operation.props.order)] : [],
    );

    const { lower = '', upper = '' } = Object.fromEntries(orders) as Record<string, string>;
    expect('V00003' < lower && lower < upper).toBe(true);
  });

  it('with a shape moved under notes should leave it below them', () => {
    const document = new TestDocument(
      testObject('ground', 'shape', { order: 'V00001' }),
      testObject('note', 'note', { order: 'V00002', x: 300 }),
    );

    const operations = layDown(document, ['ground'], { x: 300, y: 0 });

    expect(operations).toEqual([{ op: 'set', object: 'ground', props: { x: 300, y: 0 } }]);
  });

  it('OBJ-05 AK1: with a frame should take along what it holds', () => {
    const document = new TestDocument(
      testObject('frame', 'frame'),
      testObject('held', 'note', { x: 50, y: 50, parent: 'frame' }),
      testObject('other', 'note', { x: 2000 }),
    );

    const operations = layDown(document, ['frame'], { x: 100, y: 0 });

    expect(operations).toEqual([
      { op: 'set', object: 'frame', props: { x: 100, y: 0 } },
      { op: 'set', object: 'held', props: { x: 150, y: 50 } },
    ]);
  });

  it('OBJ-04 AK2: with a connector should move only its free end', () => {
    const start = { object: 'a', anchor: null, x: 0, y: 0 };
    const end = { object: null, anchor: null, x: 500, y: 80 };
    const document = new TestDocument(
      testObject('a', 'note'),
      testObject('c', 'connector', { start, end }),
    );

    const operations = layDown(document, ['c'], { x: 10, y: 20 });

    expect(operations).toEqual([
      { op: 'set', object: 'c', props: { end: { ...end, x: 510, y: 100 } } },
    ]);
  });
});
