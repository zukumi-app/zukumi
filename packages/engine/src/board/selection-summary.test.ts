import type { BoardObject } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Hand } from './hand.ts';
import { Selection } from './selection.ts';
import { SelectionSummary } from './selection-summary.ts';
import { setUp } from './test-support.ts';
import { range } from '../range.ts';

const notes = range(40).map((index) =>
  testObject(`n${String(index)}`, 'note', { x: 300 * index, y: 0 }),
);
const ids = notes.map(({ id }) => id);
const NOWHERE = { x: 0, y: 0 };

function summaryOf(selected: string[], objects: readonly BoardObject[] = notes) {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(...objects));
  const selection = new Selection(scene);
  selection.set(selected, 'program');
  return { scene, selection, hand: new Hand(), summary: new SelectionSummary(scene, selection) };
}

describe('moving the pointer with everything selected', () => {
  it('Q-01: with the pointer only moving should not go through the selection', () => {
    const { scene, selection, send } = setUp(...notes);
    selection.set(ids, 'program');
    send('pointermove', 100, 100);
    const get = vi.spyOn(scene, 'get');

    for (const x of [110, 120, 130, 140]) send('pointermove', x, 100);

    // Only what is close to the pointer matters, however much is selected.
    expect(get.mock.calls.length).toBeLessThan(ids.length);
  });

  it('Q-01: with everything in the hand should not go through the selection for every step', () => {
    const { scene, hand, summary } = summaryOf(ids);
    hand.lift(ids);
    summary.bounds(hand.held, NOWHERE, []);
    const get = vi.spyOn(scene, 'get');

    for (const x of [10, 20, 30]) {
      hand.carry({ x, y: 0 });
      summary.bounds(hand.held, hand.offset, []);
    }

    expect(get).not.toHaveBeenCalled();
  });
});

describe('scaling frames with other objects', () => {
  it('OBJ-05: with a text in a frame should stop where its letters would get too small', () => {
    const { summary } = summaryOf(
      ['frame', 'shape'],
      [
        testObject('frame', 'frame', { width: 1000, height: 600 }),
        testObject('t', 'text', { parent: 'frame', fontSize: 16 }),
        testObject('shape', 'shape', { x: 1200, width: 400, height: 400 }),
      ],
    );

    expect(summary.scalable?.least).toBe(0.5);
  });

  it('with only kinds of a fixed size selected should not scale what they hold', () => {
    const { summary } = summaryOf(
      ['k1', 'k2'],
      [
        testObject('k1', 'kanban'),
        testObject('k2', 'kanban', { x: 2000 }),
        testObject('n', 'note', { parent: 'k1' }),
      ],
    );

    expect(summary.scalable).toBeNull();
  });
});

describe('bounds of the selection', () => {
  it('ZFL-05 AK1: with one of two objects in the hand should enclose both where they are shown', () => {
    const { hand, summary } = summaryOf(['n0', 'n1']);
    hand.lift(['n1']);

    const bounds = summary.bounds(hand.held, { x: 100, y: 50 }, []);

    expect(bounds).toEqual({ x: 0, y: 0, width: 600, height: 250 });
  });

  it('ZFL-05 AK2: with an object moved by someone else should follow it', () => {
    const { summary } = summaryOf(['n0', 'n1']);
    const move = { key: 'moved-c1', objects: new Set(['n0']), offset: { x: 0, y: -100 } };

    const bounds = summary.bounds(null, NOWHERE, [move]);

    expect(bounds).toEqual({ x: 0, y: -100, width: 500, height: 300 });
  });

  it('OBJ-14 AK9: with copies in the hand should stay with the objects', () => {
    const { hand, summary } = summaryOf(['n0']);
    hand.lift(['n0']);
    hand.carry({ x: 100, y: 0 }, true);

    const bounds = summary.bounds(hand.held, hand.offset, []);

    expect(bounds).toEqual({ x: 0, y: 0, width: 200, height: 200 });
  });

  it('with the selection or an object changed should be worked out again', () => {
    const { scene, selection, summary } = summaryOf(['n0', 'n1']);
    const first = summary.scalable?.rect.width;
    scene.override('n1', testObject('n1', 'note', { x: 900, y: 0 }));
    const afterChange = summary.scalable?.rect.width;

    selection.set(['n0', 'n2', 'n3'], 'program');

    expect([first, afterChange, summary.scalable?.rect.width]).toEqual([500, 1100, 1100]);
  });

  it('with nothing selected should have no bounds', () => {
    const { summary } = summaryOf([]);

    expect([summary.bounds(null, NOWHERE, []), summary.scalable]).toEqual([null, null]);
  });
});
