import { describe, expect, it } from 'vitest';
import { hand } from './navigate.ts';
import { select } from './select.ts';
import { createBoard, TestPointer } from './test-support.ts';

const start = { x: 200, y: 200 };

describe('moving the view', () => {
  it('ZFL-01 AK3: with the hand should follow the pointer, even over objects', () => {
    const pointer = new TestPointer(createBoard(), hand);

    pointer.down(start).move({ x: 210, y: 190 });

    expect(pointer.effects).toEqual([{ type: 'pan', by: { x: 10, y: -10 } }]);
  });

  it('ZFL-01 AK3: with the middle button should follow the pointer', () => {
    const pointer = new TestPointer(createBoard(), select, { button: 1 });

    pointer.down(start).move({ x: 210, y: 200 });

    expect(pointer.kinds).toEqual(['pan']);
  });

  it('ZFL-01 AK2: with a swing should stand still as soon as the pointer lets go', () => {
    const pointer = new TestPointer(createBoard(), hand);

    pointer
      .down(start, { time: 0 })
      .move({ x: 240, y: 200 }, { time: 20 })
      .up({ x: 240, y: 200 }, { time: 25 })
      .rest(41);

    expect(pointer.effects).toEqual([{ type: 'pan', by: { x: 40, y: 0 } }]);
    expect(pointer.runner.isActive).toBe(false);
  });

  it('ZFL-01 AK3: with the right button dragged should move the view without a menu', () => {
    const pointer = new TestPointer(createBoard(), select, { button: 2 });

    pointer.down(start).move({ x: 260, y: 200 }).up({ x: 260, y: 200 }, { time: 500 });

    expect(pointer.kinds).toEqual(['pan']);
  });

  it('ZFL-01 AK3: with the right button clicked should open the menu for the object below', () => {
    const board = createBoard();
    const pointer = new TestPointer(board, select, { button: 2 });

    pointer.click(start);

    expect(board.selection).toEqual(['a']);
    expect(pointer.last('menu')).toEqual({ type: 'menu', at: start });
  });
});

describe('two fingers', () => {
  const first = { device: 'touch', pointer: 1 } as const;
  const second = { device: 'touch', pointer: 2 } as const;

  it('ZFL-01 AK3: with fingers spread should zoom around their middle', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down({ x: 100, y: 0 }, first).down({ x: 200, y: 0 }, second);
    pointer.move({ x: 300, y: 0 }, second);

    expect(pointer.effects).toEqual([
      { type: 'pan', by: { x: 50, y: 0 } },
      { type: 'zoom', factor: 2, anchor: { x: 200, y: 0 } },
    ]);
  });

  it('with a second finger during a drag should put the objects back first', () => {
    const pointer = new TestPointer(createBoard({ selection: ['a'] }), select);

    pointer.down(start, first).move({ x: 260, y: 200 }, first).down({ x: 400, y: 0 }, second);

    expect(pointer.kinds.at(-1)).toBe('put_back');
    expect(pointer.runner.name).toBe('pan');
  });

  it('with one finger lifted should go on with the other', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.down({ x: 100, y: 0 }, first).down({ x: 200, y: 0 }, second);
    pointer.up({ x: 100, y: 0 }, first).move({ x: 230, y: 0 }, second);

    expect(pointer.effects).toEqual([{ type: 'pan', by: { x: 30, y: 0 } }]);
  });
});
