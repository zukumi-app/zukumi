import type { Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { Guide, Snap } from '../snapping/snap.ts';
import { select } from './select.ts';
import { createBoard, TestPointer } from './test-support.ts';
import type { ToolContext } from './tool.ts';

const onA = { x: 200, y: 200 };
const onB = { x: 500, y: 200 };
const empty = { x: 50, y: 50 };
const withShift = { shift: true, adds: true };
/** Ctrl, or Cmd on a Mac. */
const withAddKey = { exact: true, adds: true };

describe('select tool', () => {
  it('with a click on an object should select it', () => {
    const board = createBoard();

    new TestPointer(board, select).click(onA);

    expect(board.selection).toEqual(['a']);
  });

  it('with a click on an empty place should select nothing', () => {
    const board = createBoard({ selection: ['a'] });

    new TestPointer(board, select).click(empty);

    expect(board.selection).toEqual([]);
  });

  it('ZFL-04 AK2: with Shift and a click should extend the selection', () => {
    const board = createBoard({ selection: ['a'] });

    new TestPointer(board, select).click(onB, withShift);

    expect(board.selection).toEqual(['a', 'b']);
  });

  it('ZFL-04 AK2: with Shift and a click on a selected object should take it out', () => {
    const board = createBoard({ selection: ['a', 'b'] });

    new TestPointer(board, select).click(onA, withShift);

    expect(board.selection).toEqual(['b']);
  });

  it('ZFL-04 AK2: with Ctrl or Cmd and a click should extend the selection', () => {
    const board = createBoard({ selection: ['a'] });

    new TestPointer(board, select).click(onB, withAddKey);

    expect(board.selection).toEqual(['a', 'b']);
  });

  it('with Ctrl or Cmd and a drag should move only the object below, as without a key', () => {
    const pointer = new TestPointer(createBoard({ selection: ['a'] }), select);

    pointer.down(onB, withAddKey).move({ x: 530, y: 200 }, withAddKey);

    expect(pointer.last('lift')?.objects).toEqual(['b']);
    expect(pointer.last('carry')?.by).toEqual({ x: 30, y: 0 });
  });

  it('with a click on the only selected object should select it again, now with the pointer', () => {
    const pointer = new TestPointer(createBoard({ selection: ['a'] }), select);

    pointer.click(onA);

    expect(pointer.effects).toEqual([{ type: 'select', objects: ['a'] }]);
  });

  it('ZFL-04 AK2: with selecting several switched on should extend with every tap', () => {
    const board = createBoard({ selection: ['a'], context: { multiSelect: true } });

    new TestPointer(board, select, { device: 'touch' }).click(onB);

    expect(board.selection).toEqual(['a', 'b']);
  });

  it('with a click on one of several selected objects should select only this one', () => {
    const board = createBoard({ selection: ['a', 'b'] });

    new TestPointer(board, select).click(onA);

    expect(board.selection).toEqual(['a']);
  });

  describe('connectors that cover each other', () => {
    /** Two of them lie at the same place, and "a" is on top. */
    const covering = (selection: string[]) =>
      createBoard({ selection, context: { onSameLine: () => ['a', 'under'] } });

    it.each([
      ['nothing', [], ['a']],
      ['the upper one', ['a'], ['under']],
      ['the lower one', ['under'], ['a']],
      ['both', ['a', 'under'], ['a']],
      ['something else', ['b'], ['a']],
    ])(
      'OBJ-04 AK12: with %s selected should choose the next one with a click',
      (_, selection, chosen) => {
        const board = covering(selection);

        new TestPointer(board, select).click(onA);

        expect(board.selection).toEqual(chosen);
      },
    );

    it('OBJ-04 AK12: with a finger should choose the lower one with the second tap', () => {
      const board = covering([]);

      new TestPointer(board, select, { device: 'touch' }).click(onA).click(onA);

      expect(board.selection).toEqual(['under']);
    });

    it('OBJ-04 AK12: with the lower one selected should drag, open and offer the menu for that one', () => {
      const [dragging, opening, asking] = [
        new TestPointer(covering(['under']), select),
        new TestPointer(covering(['under']), select),
        new TestPointer(covering(['under']), select, { button: 2 }),
      ];

      dragging.down(onA).move({ x: 260, y: 200 });
      opening.click(onA, { clicks: 2 });
      asking.click(onA);

      expect(dragging.last('lift')?.objects).toEqual(['under']);
      expect(opening.last('write')?.object).toBe('under');
      expect(asking.kinds).toEqual(['menu']);
    });
  });

  it('OBJ-14 AK3: with a double click should open the text where it was clicked', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.click(onA).click(onA, { clicks: 2 });

    expect(pointer.last('write')).toEqual({ type: 'write', object: 'a', at: onA });
  });

  it('with a double click and without the right to edit should not open the text', () => {
    const pointer = new TestPointer(createBoard({ context: { readOnly: true } }), select);

    pointer.click(onA).click(onA, { clicks: 2 });

    expect(pointer.kinds).not.toContain('write');
  });

  it('ZFL-04 AK1: with a marquee should select every object it touches', () => {
    const board = createBoard();

    new TestPointer(board, select).down(empty).move({ x: 101, y: 101 }).up({ x: 101, y: 101 });

    expect(board.selection).toEqual(['a']);
  });

  it('ZFL-04 AK2: with a marquee and Shift should keep what was selected', () => {
    const board = createBoard({ selection: ['b'] });

    new TestPointer(board, select).down(empty, withShift).move(onA, withShift).up(onA, withShift);

    expect(board.selection).toEqual(['b', 'a']);
  });

  it('ZFL-04 AK2: with a marquee and Ctrl or Cmd should keep what was selected', () => {
    const board = createBoard({ selection: ['b'] });

    new TestPointer(board, select).down(empty, withAddKey).move({ x: 150, y: 150 }, withAddKey);

    expect(board.selection).toEqual(['b', 'a']);
  });

  it('with Escape during a marquee should restore the selection', () => {
    const board = createBoard();
    const pointer = new TestPointer(board, select);

    pointer.down(empty).move(onA).escape();

    expect(board.selection).toEqual([]);
    expect(pointer.last('marquee')?.area).toBeNull();
  });

  it('ZFL-05 AK1: with a drag should take the object along at once', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down(onA).move({ x: 230, y: 215 });

    expect(pointer.last('lift')?.objects).toEqual(['a']);
    expect(pointer.last('carry')?.by).toEqual({ x: 30, y: 15 });
  });

  it('with a movement below the threshold should not move anything', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down(onA).move({ x: 203, y: 201 }).up({ x: 203, y: 201 });

    expect(pointer.kinds).not.toContain('lift');
    expect(pointer.kinds).not.toContain('pan');
  });

  it('with several selected objects should move all of them', () => {
    const pointer = new TestPointer(createBoard({ selection: ['a', 'b'] }), select);

    pointer.down(onA).move({ x: 300, y: 200 });

    expect(pointer.last('lift')?.objects).toEqual(['a', 'b']);
  });

  it('with Shift during a drag should stay on one axis', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down(onA).move({ x: 230, y: 290 }, { shift: true });

    expect(pointer.last('carry')?.by).toEqual({ x: 0, y: 90 });
  });

  it('with Escape during a drag should put the objects back', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down(onA).move(onB).escape().up(onB);

    expect(pointer.kinds.at(-1)).toBe('put_back');
    expect(pointer.kinds).not.toContain('lay_down');
  });

  it('with a drag and without the right to edit should move the view', () => {
    const pointer = new TestPointer(createBoard({ context: { readOnly: true } }), select);

    pointer.down(onA).move(onB);

    expect(pointer.kinds).not.toContain('lift');
    expect(pointer.last('pan')?.by).toEqual({ x: 300, y: 0 });
  });
});

describe('select tool with a finger', () => {
  const finger = { device: 'touch' } as const;

  it('ZFL-01 AK3: with a drag on an object that is not selected should move the view', () => {
    const pointer = new TestPointer(createBoard(), select, finger);

    pointer.down(onA).move({ x: 260, y: 200 });

    expect(pointer.kinds).toEqual(['pan']);
  });

  it('with a drag on a selected object should move it', () => {
    const pointer = new TestPointer(createBoard({ selection: ['a'] }), select, finger);

    pointer.down(onA).move({ x: 260, y: 200 });

    expect(pointer.last('lift')?.objects).toEqual(['a']);
  });

  it('with a second tap should open the text', () => {
    const pointer = new TestPointer(createBoard(), select, finger);

    pointer.click(onA).click(onA);

    expect(pointer.last('write')?.object).toBe('a');
  });

  it.each([
    ['a finger', finger],
    ['a pen', { device: 'pen' } as const],
  ])('ZFL-01 AK3: with %s held on an object should open its menu', (_device, input) => {
    const board = createBoard();
    const pointer = new TestPointer(board, select, input);

    pointer.down(onA, { time: 1000 }).rest(1549).rest(1550);

    expect(board.selection).toEqual(['a']);
    expect(pointer.kinds).toEqual(['select', 'menu']);
  });

  it('ZFL-01 AK3: with a pen in use should always move the view', () => {
    const board = createBoard({ selection: ['a'], context: { penInUse: true } });
    const pointer = new TestPointer(board, select, finger);

    pointer.down(onA).move({ x: 260, y: 200 });

    expect(pointer.kinds).toEqual(['pan']);
  });
});

describe('groups', () => {
  const unitOf: ToolContext['unitOf'] = (object, selected) =>
    // The group counts as open while only a part of it is selected.
    selected.size === 1 && object !== 'c' ? [object] : object === 'c' ? ['c'] : ['a', 'b'];
  const context = { unitOf };

  it('ZFL-04 AK3: with a click on a member should select the whole group', () => {
    const board = createBoard({ context });

    new TestPointer(board, select).click(onA);

    expect(board.selection).toEqual(['a', 'b']);
  });

  it('ZFL-04 AK3: with a double click should select the single object and not write yet', () => {
    const board = createBoard({ context });
    const pointer = new TestPointer(board, select);

    pointer.click(onA).click(onA, { clicks: 2 });

    expect(board.selection).toEqual(['a']);
    expect(pointer.kinds).not.toContain('write');
  });

  it('ZFL-04 AK3: with a double click on the single object should open its text', () => {
    const pointer = new TestPointer(createBoard({ context, selection: ['a'] }), select);

    pointer.click(onA).click(onA, { clicks: 2 });

    expect(pointer.last('write')?.object).toBe('a');
  });

  it('ZFL-04 AK3: with taps should first select the group, then the object, then write', () => {
    const board = createBoard({ context });
    const pointer = new TestPointer(board, select, { device: 'touch' });

    const selections = [1, 2, 3].map(() => {
      pointer.click(onA);
      return board.selection.join(' ');
    });

    expect(selections).toEqual(['a b', 'a', 'a']);
    expect(pointer.kinds.filter((kind) => kind === 'write')).toHaveLength(1);
  });

  it('with a member dragged should move the whole group', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move({ x: 260, y: 200 });

    expect(pointer.last('lift')?.objects).toEqual(['a', 'b']);
  });

  it('with Shift and a click should take the whole group out', () => {
    const board = createBoard({ context, selection: ['a', 'b'] });

    new TestPointer(board, select).click(onA, withShift);

    expect(board.selection).toEqual([]);
  });

  it('with a marquee around one member should select the whole group', () => {
    const board = createBoard({ context });

    new TestPointer(board, select).down(empty).move({ x: 150, y: 150 }).up({ x: 150, y: 150 });

    expect(board.selection).toEqual(['a', 'b']);
  });
});

describe('locked objects', () => {
  const context = { isFixed: () => true };

  it('ZFL-09 AK1: with a click should select it', () => {
    const board = createBoard({ context });

    new TestPointer(board, select).click(onA);

    expect(board.selection).toEqual(['a']);
  });

  it('ZFL-09 AK1: with a drag should select what lies in front of it instead of moving it', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move({ x: 450, y: 200 });

    expect(pointer.kinds).not.toContain('lift');
    expect(pointer.last('marquee')?.area).toEqual({ x: 200, y: 200, width: 250, height: 0 });
  });

  it('with a finger dragged should move the view', () => {
    const board = createBoard({ context, selection: ['a'] });
    const pointer = new TestPointer(board, select, { device: 'touch' });

    pointer.down(onA).move({ x: 260, y: 200 });

    expect(pointer.kinds).toEqual(['pan']);
  });
});

describe('lining up while dragging', () => {
  const guides: readonly Guide[] = [
    { type: 'line', axis: 'x', at: 300, from: 0, to: 9 },
    { type: 'line', axis: 'y', at: 100, from: 0, to: 9 },
  ];
  const snap = (): Snap => ({ by: { x: 3, y: -2 }, guides });
  const corner = (point: Point): Point => point;
  const context = { snapping: { move: snap, place: snap, resize: snap, corner } };
  const to = { x: 260, y: 220 };

  it('ZFL-07 AK1, AK3: with a neighbour close by should snap to it and show why', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move(to);

    const by = { x: 63, y: 18 };
    expect(pointer.last('carry')).toEqual({ type: 'carry', by, guides, copies: false });
  });

  it('ZFL-07 AK2: with Ctrl held should follow the pointer exactly', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move(to, { exact: true });

    expect(pointer.last('carry')).toMatchObject({ by: { x: 60, y: 20 }, guides: [] });
  });

  it('with Shift held should only snap along the axis it moves on', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move(to, { shift: true });

    expect(pointer.last('carry')).toMatchObject({ by: { x: 63, y: 0 }, guides: [guides[0]] });
  });

  it('OBJ-14 AK9: with Alt held should take copies along, as long as it is held', () => {
    const pointer = new TestPointer(createBoard({ context }), select);

    pointer.down(onA).move(to, { alt: true }).move(to);

    const copies = pointer.effects.flatMap((effect) =>
      effect.type === 'carry' ? effect.copies : [],
    );
    expect(copies).toEqual([true, false]);
  });
});
