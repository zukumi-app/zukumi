import { expect, it } from 'vitest';
import { laser } from './laser.ts';
import { createBoard, TestPointer } from './test-support.ts';

const start = { x: 10, y: 10 };

it('ZUS-12 AK1: with the pointer held and moved should draw along its way, also over objects', () => {
  const pointer = new TestPointer(createBoard(), laser);

  pointer.down(start).move({ x: 150, y: 150 }).up({ x: 160, y: 150 });

  expect(pointer.effects).toEqual([
    { type: 'point', places: [start] },
    { type: 'point', places: [{ x: 150, y: 150 }] },
    { type: 'point', places: [{ x: 160, y: 150 }] },
  ]);
  expect(pointer.runner.isActive).toBe(false);
});

it('ZUS-12 AK1: with a quick movement should draw every place in between', () => {
  const pointer = new TestPointer(createBoard(), laser);
  const trail = [30, 60, 90].map((x) => ({ at: { x, y: 10 }, pressure: 0.5 }));

  pointer.down(start).move({ x: 90, y: 10 }, { trail });

  expect(pointer.last('point')).toEqual({ type: 'point', places: trail.map(({ at }) => at) });
});

it('ZUS-12 AK1: with the right to look only should draw as well', () => {
  const pointer = new TestPointer(createBoard({ context: { readOnly: true } }), laser);

  pointer.down(start);

  expect(pointer.kinds).toEqual(['point']);
});

it('ZUS-12 AK1: with Escape should stop without a further place', () => {
  const pointer = new TestPointer(createBoard(), laser);

  pointer.down(start).escape().move({ x: 50, y: 50 });

  expect(pointer.effects).toEqual([{ type: 'point', places: [start] }]);
});

it('ZFL-01 AK3: with a pen in use should move the view with a finger', () => {
  const board = createBoard({ context: { penInUse: true } });
  const pointer = new TestPointer(board, laser, { device: 'touch' });

  pointer.down(start).move({ x: 60, y: 10 });

  expect(pointer.kinds).toEqual(['pan']);
});
