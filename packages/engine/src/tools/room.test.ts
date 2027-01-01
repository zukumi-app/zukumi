import { expect, it } from 'vitest';
import { room } from './room.ts';
import { createBoard, TestPointer } from './test-support.ts';

it.each([
  { way: 'sideways', to: { x: 60, y: 20 }, axis: 'x', line: 10, distance: 50 },
  { way: 'up', to: { x: 20, y: -40 }, axis: 'y', line: 10, distance: -50 },
])(
  'ZFL-14: with a first movement $way should push along this axis',
  ({ to, axis, line, distance }) => {
    const pointer = new TestPointer(createBoard(), room);

    pointer.down({ x: 10, y: 10 }).move(to).up(to);

    expect(pointer.effects).toEqual([
      { type: 'open_room', axis, line },
      { type: 'widen_room', distance, isExact: false },
      { type: 'widen_room', distance, isExact: false },
      { type: 'finish_room' },
    ]);
  },
);

it('ZFL-14: with the direction chosen should keep it, wherever the pointer goes', () => {
  const pointer = new TestPointer(createBoard(), room);

  pointer.down({ x: 10, y: 10 }).move({ x: 40, y: 10 }).move({ x: 50, y: 300 });

  expect(pointer.last('widen_room')).toMatchObject({ distance: 40 });
});

it('ZFL-14: with Shift held while dragging should push the other way until it is let go', () => {
  const pointer = new TestPointer(createBoard(), room);
  const to = { x: 60, y: 30 };

  pointer.down({ x: 10, y: 10 }).move(to).move(to, { shift: true }).move(to).up(to);

  expect(pointer.effects).toEqual([
    { type: 'open_room', axis: 'x', line: 10 },
    { type: 'widen_room', distance: 50, isExact: false },
    { type: 'open_room', axis: 'y', line: 10 },
    { type: 'widen_room', distance: 20, isExact: false },
    { type: 'open_room', axis: 'x', line: 10 },
    { type: 'widen_room', distance: 50, isExact: false },
    { type: 'widen_room', distance: 50, isExact: false },
    { type: 'finish_room' },
  ]);
});

it('ZFL-14: with Shift held from the start should keep the direction until the key changes', () => {
  const pointer = new TestPointer(createBoard(), room);
  const [to, held] = [{ x: 60, y: 30 }, { shift: true }];

  pointer.down({ x: 10, y: 10 }, held).move(to, held).move(to);

  expect(pointer.effects).toMatchObject([
    { type: 'open_room', axis: 'x' },
    { type: 'widen_room', distance: 50 },
    { type: 'open_room', axis: 'y' },
    { type: 'widen_room', distance: 20 },
  ]);
});

it('ZFL-14 AK6: with a click alone should make room for a note there', () => {
  const pointer = new TestPointer(createBoard(), room);

  pointer.click({ x: 10, y: 10 });

  expect(pointer.effects).toEqual([{ type: 'room_for_note', at: { x: 10, y: 10 } }]);
});

it('ZFL-14 AK6: with Escape before letting go should make no room', () => {
  const pointer = new TestPointer(createBoard(), room);

  pointer.down({ x: 10, y: 10 }).escape();

  expect(pointer.effects).toEqual([]);
});

it('ZFL-14: with Escape should give up', () => {
  const pointer = new TestPointer(createBoard(), room);

  pointer.down({ x: 10, y: 10 }).move({ x: 60, y: 10 }).escape();

  expect(pointer.kinds.at(-1)).toBe('cancel_room');
});

it('ZFL-01 AK3: with a finger while a pen is in use should move the view', () => {
  const pointer = new TestPointer(createBoard({ context: { penInUse: true } }), room, {
    device: 'touch',
  });

  pointer.down({ x: 10, y: 10 }).move({ x: 60, y: 10 });

  expect(pointer.kinds).toEqual(['pan']);
});
