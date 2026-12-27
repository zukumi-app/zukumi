import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { type Arrangement, LayerStack } from './layers.ts';

function connectorFrom(from: string, to: string): BoardObject {
  const [start, end] = [from, to].map((object) => ({ object, anchor: null, x: 0, y: 0 }));
  return testObject('c', 'connector', {
    order: 'V00001',
    route: 'straight',
    endTip: 'none',
    start,
    end,
  } as object);
}

function setUp(...others: BoardObject[]): {
  stack: LayerStack;
  atRest: Arrangement;
  change: (object: BoardObject) => void;
} {
  const scene = new Scene(() => undefined);
  const notes = [testObject('a', 'note'), testObject('b', 'note', { x: 300 })];
  const document = new TestDocument(...notes, ...others);
  scene.load(document);
  return {
    change: (object) => {
      document.put(object);
      scene.refresh([object.id]);
    },
    stack: new LayerStack(),
    atRest: {
      scene,
      held: null,
      foreign: [],
      expanded: null,
      marks: [],
      marquee: null,
      guides: [],
      ghost: null,
      announced: { places: new Map(), groups: [] },
      motionRevision: '0',
    },
  };
}

const carried = {
  objects: new Set(['a']),
  offset: { x: 40, y: 0 },
  copies: false,
  isPushed: false,
};

describe('layers', () => {
  it('NOT-13 AK1: with a note in the hand should show it on top with the strongest shadow', () => {
    const { stack, atRest } = setUp();

    const layers = stack.arrange({ ...atRest, held: carried, motionRevision: '1' });

    const [board, held] = ['board', 'held'].map((key) => layers.find((layer) => layer.key === key));
    expect(board?.groups.map(({ object }) => object)).toEqual(['b']);
    expect(held).toMatchObject({ lift: 1, offset: { x: 40, y: 0 }, groups: [{ object: 'a' }] });
  });

  it('NOT-13 AK1, AK2: with the note let go should lie flat in the next picture', () => {
    const { stack, atRest } = setUp();
    stack.arrange({ ...atRest, held: carried, motionRevision: '1' });

    const layers = stack.arrange({ ...atRest, motionRevision: '2' });

    const board = layers.find(({ key }) => key === 'board');
    expect(layers.every(({ lift }) => lift === 0)).toBe(true);
    expect(board?.groups.map(({ object }) => object)).toEqual(['a', 'b']);
  });

  it('OBJ-04 AK2, AK3: with one end in the hand should show the connector as it will run', () => {
    const { stack, atRest } = setUp(connectorFrom('a', 'b'));

    const layers = [
      { x: 0, y: 0 },
      { x: 0, y: 500 },
    ].map((offset) =>
      stack.arrange({ ...atRest, held: { ...carried, offset }, motionRevision: '1' }),
    );

    const ways = layers.map((shown) => {
      const [item] = shown.find(({ key }) => key === 'connectors')?.groups[0]?.items ?? [];
      return item?.type === 'path' ? item.path : null;
    });
    // From the right side of the first note to the left side of the second one.
    expect(ways[0]).toEqual([
      ['M', 200, 100],
      ['L', 300, 100],
    ]);
    expect(ways[1]).not.toEqual(ways[0]);
    const board = layers[1]?.find(({ key }) => key === 'board');
    expect(board?.groups.map(({ object }) => object)).toEqual(['b']);
  });

  it('NOT-02 AK1: with a square note made wide should keep its connector at its new side', () => {
    const { stack, atRest, change } = setUp(connectorFrom('a', 'b'));
    stack.arrange(atRest);

    // As the change of the format moves the corner, the middle stays.
    change(testObject('a', 'note', { format: 'wide', x: -70 }));

    const [item] =
      stack
        .arrange({ ...atRest, motionRevision: '1' })
        .flatMap(({ groups }) => groups)
        .find(({ object }) => object === 'c')?.items ?? [];
    expect(item).toMatchObject({
      path: [
        ['M', 270, 100],
        ['L', 300, 100],
      ],
    });
  });

  it('OBJ-04 AK2: with both ends in the hand should move the connector along unchanged', () => {
    const { stack, atRest } = setUp(connectorFrom('a', 'b'));
    const both = { ...carried, objects: new Set(['a', 'b']) };

    const layers = stack.arrange({ ...atRest, held: both, motionRevision: '1' });

    const held = layers.find(({ key }) => key === 'held');
    expect(held?.groups.map(({ object }) => object)).toEqual(['a', 'b', 'c']);
    // The connector itself is not selected.
    expect(held?.marks).toHaveLength(2);
    expect(layers.some(({ key }) => key === 'connectors')).toBe(false);
  });

  it('OBJ-14 AK9: with copies in the hand should leave the objects where they are', () => {
    const { stack, atRest } = setUp(connectorFrom('a', 'b'));
    const copied = { ...carried, objects: new Set(['a', 'c']), copies: true, isPushed: false };

    const layers = stack.arrange({ ...atRest, held: copied, motionRevision: '1' });

    const shown = ['board', 'held'].map((key) => layers.find((layer) => layer.key === key)?.groups);
    expect(shown[0]?.map(({ object }) => object)).toEqual(['a', 'b', 'c']);
    // The copy of the connector would lose an end.
    expect(shown[1]?.map(({ object }) => object)).toEqual(['a']);
  });

  it('NOT-13 AK2: with a resting pointer should show the same picture again', () => {
    const { stack, atRest } = setUp();
    const holding = { ...atRest, held: carried, motionRevision: '1' };
    const before = stack.arrange(holding);

    const after = stack.arrange(holding);

    expect(after).toEqual(before);
  });

  it('with a tool waiting should show what it would create above everything else', () => {
    const { stack, atRest } = setUp();
    const [entry] = atRest.scene.layers;
    if (entry === undefined) throw new Error('The board is empty.');
    const group = atRest.scene.groupOf(entry);

    const layers = stack.arrange({ ...atRest, ghost: { group, at: { x: 7, y: 9 } } });

    expect(layers.at(-2)).toMatchObject({ key: 'ghost', groups: [group], offset: { x: 7, y: 9 } });
  });

  it('NOT-06 AK1: with an object waiting for a confirmation should only show it at its new place', () => {
    const { stack, atRest } = setUp();
    const [entry] = atRest.scene.layers;
    if (entry === undefined) throw new Error('The board is empty.');
    const group = atRest.scene.groupOf(entry);

    const layers = stack.arrange({
      ...atRest,
      announced: { places: new Map([['a', group.bounds]]), groups: [group] },
    });

    const shown = ['board', 'announced'].map((key) => layers.find((layer) => layer.key === key));
    expect(shown[0]?.groups.map(({ object }) => object)).toEqual(['b']);
    expect(shown[1]?.groups).toEqual([group]);
  });

  it('with an object carried on should only change its offset', () => {
    const { stack, atRest } = setUp();
    const before = stack.arrange({ ...atRest, held: carried, motionRevision: '1' });

    const after = stack.arrange({
      ...atRest,
      held: { ...carried, offset: { x: 90, y: 5 } },
      motionRevision: '1',
    });

    expect(after.map(({ revision }) => revision)).toEqual(before.map(({ revision }) => revision));
    expect(after.find(({ key }) => key === 'held')?.offset).toEqual({ x: 90, y: 5 });
  });
});
