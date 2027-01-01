import { describe, expect, it } from 'vitest';
import { hand } from './navigate.ts';
import { select } from './select.ts';
import { createBoard, TestPointer } from './test-support.ts';

const finger = (pointer: number) => ({ device: 'touch', pointer }) as const;

it('with a cancelled palm should keep the pen gesture', () => {
  const pointer = new TestPointer(createBoard(), hand, { device: 'pen' });
  pointer.down({ x: 100, y: 100 }).down({ x: 200, y: 100 }, finger(2));

  pointer.lose(2).move({ x: 120, y: 100 });

  expect(pointer.last('pan')?.by).toEqual({ x: 20, y: 0 });
});

it('with two palms beside a pen should keep following the pen', () => {
  const pointer = new TestPointer(createBoard(), hand, { device: 'pen' });
  pointer.down({ x: 100, y: 100 });

  pointer.down({ x: 200, y: 100 }, finger(2)).down({ x: 300, y: 100 }, finger(3));
  pointer.move({ x: 120, y: 100 });

  expect(pointer.last('pan')?.by).toEqual({ x: 20, y: 0 });
  expect(pointer.last('zoom')).toBeUndefined();
});

it('with a third finger cancelled should keep zooming with the first two', () => {
  const pointer = new TestPointer(createBoard(), hand);
  pointer.down({ x: 100, y: 100 }, finger(1)).down({ x: 200, y: 100 }, finger(2));

  pointer.down({ x: 300, y: 100 }, finger(3)).lose(3).move({ x: 300, y: 100 }, finger(2));

  expect(pointer.last('zoom')?.factor).toBe(2);
});

it('with the leading pen cancelled should end its gesture', () => {
  const pointer = new TestPointer(createBoard(), hand, { device: 'pen' });

  pointer.down({ x: 100, y: 100 }).lose(1);

  expect(pointer.runner.isActive).toBe(false);
});

describe('one gesture at a time', () => {
  it('ZFL-05 AK1: with another button pressed during a drag should go on with the drag', () => {
    const pointer = new TestPointer(createBoard(), select)
      .down({ x: 150, y: 150 })
      .move({ x: 200, y: 150 });

    pointer.down({ x: 200, y: 150 }, { button: 2 }).move({ x: 250, y: 150 });

    expect(pointer.runner.name).toBe('move');
    expect(pointer.last('carry')?.by).toEqual({ x: 100, y: 0 });
  });

  it('with a second finger during a drag should put the object back and zoom instead', () => {
    const board = createBoard({ selection: ['a'] });
    const pointer = new TestPointer(board, select);
    pointer.down({ x: 150, y: 150 }, finger(1)).move({ x: 200, y: 150 }, finger(1));

    pointer.down({ x: 400, y: 150 }, finger(2));

    expect(pointer.kinds.at(-1)).toBe('put_back');
    expect(pointer.runner.name).toBe('pan');
  });

  it('with one of two fingers lifted should go on moving the view with the other', () => {
    const pointer = new TestPointer(createBoard(), hand);
    pointer.down({ x: 100, y: 100 }, finger(1)).down({ x: 300, y: 100 }, finger(2));

    pointer.up({ x: 100, y: 100 }, finger(1)).move({ x: 320, y: 110 }, finger(2));

    expect(pointer.last('pan')?.by).toEqual({ x: 20, y: 10 });
  });

  it('ZFL-05 AK3: with an object carried should let the view move at the edge, and not before', () => {
    const pointer = new TestPointer(createBoard(), select).down({ x: 150, y: 150 });
    const before = pointer.runner.pansAtEdge;

    pointer.move({ x: 200, y: 150 });

    expect([before, pointer.runner.pansAtEdge]).toEqual([false, true]);
  });

  it.each([
    { device: 'mouse', waits: false },
    { device: 'touch', waits: true },
  ] as const)(
    'ZFL-01 AK3: with $device resting should wait for the menu: $waits',
    ({ device, waits }) => {
      const pointer = new TestPointer(createBoard(), select).down({ x: 150, y: 150 }, { device });

      expect(pointer.runner.isWaiting).toBe(waits);
    },
  );

  it('with no gesture going on should ignore time and movement', () => {
    const pointer = new TestPointer(createBoard(), select);

    pointer.move({ x: 10, y: 10 }).rest(5000).escape();

    expect(pointer.effects).toEqual([]);
    expect(pointer.runner.isActive).toBe(false);
  });
});
