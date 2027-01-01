import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Selection } from './selection.ts';

const everything = { x: -100, y: -100, width: 2000, height: 1000 };

function setUp(): { selection: Selection; document: TestDocument; scene: Scene } {
  const document = new TestDocument(
    testObject('a', 'note'),
    testObject('b', 'note', { x: 300 }),
    testObject('c', 'note', { x: 600 }),
  );
  const scene = new Scene(() => undefined);
  scene.load(document);
  return { selection: new Selection(scene), document, scene };
}

describe('selection and focus', () => {
  it('BAR-01 AK5: with the focus moving on should not select anything', () => {
    const { selection } = setUp();

    selection.moveFocus(1, everything);
    selection.moveFocus(1, everything);

    expect(selection).toMatchObject({ focus: 'b', shownFocus: 'b', ids: [] });
  });

  it.each([
    { at: 'last', object: 'c', step: 1 },
    { at: 'first', object: 'a', step: -1 },
  ] as const)(
    'BAR-01 AK5: with the focus at the $at object should stay there and say so',
    ({ object, step }) => {
      const { selection } = setUp();
      selection.set([object], 'pointer');

      const next = selection.moveFocus(step, everything);

      expect(next).toBeNull();
      expect(selection.focus).toBe(object);
    },
  );

  it('WRK-11 AK3: with a part of the board covered should select only what is still seen', () => {
    const { selection } = setUp();
    selection.set(['a', 'c'], 'pointer');

    selection.leaveOut(({ x }) => x < 300);

    expect(selection).toMatchObject({ ids: ['a'], focus: null });
  });

  it('with no focus yet should begin where the person is looking', () => {
    const { selection } = setUp();

    expect(selection.moveFocus(1, { x: 500, y: 0, width: 400, height: 400 })).toBe('c');
  });

  it('BAR-01 AK5: with the focus toggled should select only this object', () => {
    const { selection } = setUp();
    selection.set(['c'], 'pointer');
    selection.moveFocus(-1, everything);

    selection.toggleFocus(false);

    expect(selection.ids).toEqual(['b']);
  });

  it('with the focus toggled and the others kept should add and remove it', () => {
    const { selection } = setUp();
    selection.set(['c'], 'pointer');
    selection.moveFocus(-1, everything);

    selection.toggleFocus(true);
    const added = selection.ids;
    selection.toggleFocus(true);

    expect([added, selection.ids]).toEqual([['c', 'b'], ['c']]);
  });
});

describe('walking on from an object that is gone', () => {
  it.each([
    { step: 1, next: 'c' },
    { step: -1, next: 'a' },
  ] as const)('BAR-01 AK5: with step $step should go to its neighbour', ({ step, next }) => {
    const { selection, document, scene } = setUp();
    selection.set(['b'], 'pointer');

    document.remove('b');
    scene.refresh(['b']);
    selection.forgetMissing();

    expect(selection.moveFocus(step, everything)).toBe(next);
  });

  it('BAR-01 AK5: with the object moved before should go on from its last place', () => {
    const { selection, document, scene } = setUp();
    selection.set(['a'], 'pointer');
    document.put(testObject('a', 'note', { x: 450 }));
    scene.refresh(['a']);
    selection.forgetMissing();

    document.remove('a');
    scene.refresh(['a']);
    selection.forgetMissing();

    expect(selection.moveFocus(1, everything)).toBe('c');
  });

  it('with the person looking elsewhere by now should begin there', () => {
    const { selection, document, scene } = setUp();
    selection.set(['c'], 'pointer');

    document.remove('c');
    scene.refresh(['c']);
    selection.forgetMissing();

    expect(selection.moveFocus(1, { x: -100, y: -100, width: 400, height: 400 })).toBe('a');
  });
});

describe('selecting with a pointer', () => {
  it('with a pointer should select without showing the focus', () => {
    const { selection } = setUp();

    selection.set(['b'], 'pointer');

    expect(selection).toMatchObject({ by: 'pointer', focus: 'b', shownFocus: null });
  });

  it('Q-02: with the same objects selected again should not look at every one of them', () => {
    const { selection, scene } = setUp();
    selection.set(['a', 'b'], 'pointer');
    scene.refreshLater(['a', 'b']);

    selection.set(['a', 'b'], 'program');

    expect(selection).toMatchObject({ ids: ['a', 'b'], by: 'program' });
    expect(scene.isBehind).toBe(true);
  });

  it('with a selected object deleted by someone else should forget it', () => {
    const { selection, document, scene } = setUp();
    selection.set(['a', 'b'], 'pointer');

    document.remove('b');
    scene.refresh(['b']);
    selection.forgetMissing();

    expect(selection).toMatchObject({ ids: ['a'], focus: null });
  });
});
