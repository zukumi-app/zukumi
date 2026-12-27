import { expect, it } from 'vitest';
import { erase } from './erase.ts';
import { createBoard, TestPointer } from './test-support.ts';

it('OBJ-06 AK4: with the eraser moving should wipe without gaps from place to place', () => {
  const pointer = new TestPointer(createBoard({ context: { zoom: 2 } }), erase);

  pointer.down({ x: 0, y: 0 }).move({ x: 50, y: 0 }).up({ x: 50, y: 30 });

  expect(pointer.effects).toEqual([
    { type: 'erase', from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, radius: 5 },
    { type: 'erase', from: { x: 0, y: 0 }, to: { x: 50, y: 0 }, radius: 5 },
    { type: 'erase', from: { x: 50, y: 0 }, to: { x: 50, y: 30 }, radius: 5 },
    { type: 'finish_erase' },
  ]);
});

it('OBJ-06 AK4: with Escape should bring everything back', () => {
  const pointer = new TestPointer(createBoard(), erase);

  pointer.down({ x: 0, y: 0 }).escape();

  expect(pointer.kinds.at(-1)).toBe('cancel_erase');
});
