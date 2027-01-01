import { expect, it } from 'vitest';
import { select } from './select.ts';
import { createBoard, TestPointer } from './test-support.ts';

const point = { x: 320, y: 200 };

function atConnectionPoint(readOnly = false): TestPointer {
  const board = createBoard({
    context: { readOnly, connectionPointAt: () => ({ object: 'a', side: 'right' }) },
  });
  return new TestPointer(board, select);
}

it('OBJ-04 AK9: with a click should add a following object on this side', () => {
  const pointer = atConnectionPoint();

  pointer.click(point);

  expect(pointer.effects).toEqual([{ type: 'follow', object: 'a', side: 'right' }]);
});

it('OBJ-14 AK4: with a drag should draw a connector to the pointer', () => {
  const pointer = atConnectionPoint();

  pointer.down(point).move({ x: 400, y: 250 });

  expect(pointer.effects).toEqual([
    {
      type: 'connect',
      from: { object: 'a', side: 'right' },
      to: { x: 400, y: 250 },
      isExact: false,
      isInSteps: false,
    },
  ]);
  expect(pointer.runner.name).toBe('connect');
});

it('OBJ-14 AK4: with the pointer let go should finish there', () => {
  const pointer = atConnectionPoint();

  pointer.down(point).move({ x: 400, y: 250 }).up({ x: 420, y: 260 });

  expect(pointer.effects.slice(-2)).toEqual([
    {
      type: 'connect',
      from: { object: 'a', side: 'right' },
      to: { x: 420, y: 260 },
      isExact: false,
      isInSteps: false,
    },
    { type: 'finish_connect', at: { x: 420, y: 260 } },
  ]);
});

it('with Escape should leave no connector', () => {
  const pointer = atConnectionPoint();

  pointer.down(point).move({ x: 400, y: 250 }).escape().up({ x: 420, y: 260 });

  expect(pointer.kinds.at(-1)).toBe('cancel_connect');
});

it('OBJ-04 AK2: with the end of a connector dragged should lead only this end elsewhere', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'end' }) } });
  const pointer = new TestPointer(board, select);

  pointer.down({ x: 300, y: 200 }).move({ x: 400, y: 250 }).up({ x: 420, y: 260 });

  expect(pointer.effects.slice(-2)).toEqual([
    {
      type: 'reconnect',
      object: 'c',
      end: 'end',
      to: { x: 420, y: 260 },
      isExact: false,
      isInSteps: false,
    },
    { type: 'finish_reshape' },
  ]);
});

it('OBJ-04 AK10: with a gap of a connector dragged should lead it there', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'gap-0' }) } });
  const pointer = new TestPointer(board, select);

  pointer.down({ x: 300, y: 200 }).move({ x: 300, y: 260 }).up({ x: 300, y: 270 });

  expect(pointer.effects.slice(-2)).toEqual([
    {
      ...{ type: 'lead_line', object: 'c', grip: 'gap-0' },
      ...{ from: { x: 300, y: 200 }, to: { x: 300, y: 270 } },
    },
    { type: 'finish_reshape' },
  ]);
});

it('OBJ-04 AK10: with a click on a point should choose it and with a second one remove it', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'point-1' }) } });
  const pointer = new TestPointer(board, select);

  pointer.click({ x: 300, y: 200 }).click({ x: 300, y: 200 }, { clicks: 2 });

  expect(pointer.effects).toEqual([
    { type: 'choose_point', object: 'c', point: 1 },
    { type: 'remove_point', object: 'c', point: 1 },
  ]);
});

it('OBJ-04 AK10: with a double click where a point could be added should open the text', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'gap-0' }) } });
  const pointer = new TestPointer(board, select);

  pointer.click({ x: 300, y: 200 }).click({ x: 300, y: 200 }, { clicks: 2 });

  expect(pointer.effects).toEqual([{ type: 'write', object: 'c', at: { x: 300, y: 200 } }]);
});

it('OBJ-04 AK12: with a click on the middle should choose the connector below on the same line', () => {
  const board = createBoard({
    context: {
      gripAt: () => ({ object: 'c', grip: 'gap-0' }),
      onSameLine: () => ['c', 'below'],
    },
  });

  new TestPointer(board, select).click({ x: 300, y: 200 });

  expect(board.selection).toEqual(['below']);
});

it('OBJ-04 AK12: with Ctrl held should lead the end exactly to the pointer', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'end' }) } });
  const pointer = new TestPointer(board, select);

  pointer.down({ x: 300, y: 200 }).move({ x: 400, y: 250 }, { exact: true });

  expect(pointer.effects.at(-1)).toMatchObject({ type: 'reconnect', isExact: true });
});

it('OBJ-04 AK23: with Shift held should draw a new connector in steps', () => {
  const pointer = atConnectionPoint();

  pointer.down(point).move({ x: 400, y: 250 }, { shift: true });

  expect(pointer.effects.at(-1)).toMatchObject({ type: 'connect', isInSteps: true });
});

it('OBJ-04 AK23: with Shift held should lead an end in steps', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'end' }) } });
  const pointer = new TestPointer(board, select);

  pointer.down({ x: 300, y: 200 }).move({ x: 400, y: 250 }, { shift: true });

  expect(pointer.effects.at(-1)).toMatchObject({ type: 'reconnect', isInSteps: true });
});

it('OBJ-04 AK11: with a double click on an end should let it find its place by itself', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'start' }) } });
  const pointer = new TestPointer(board, select);

  pointer.click({ x: 300, y: 200 }).click({ x: 300, y: 200 }, { clicks: 2 });

  expect(pointer.effects.at(-1)).toEqual({ type: 'loosen', object: 'c', end: 'start' });
});

it('OBJ-04 AK12: with a mere click on an end should choose it and leave it where it is', () => {
  const board = createBoard({ context: { gripAt: () => ({ object: 'c', grip: 'end' }) } });
  const pointer = new TestPointer(board, select);

  pointer.click({ x: 300, y: 200 });

  expect(pointer.effects).toEqual([{ type: 'choose_end', object: 'c', end: 'end' }]);
});

it('with no right to edit should not connect', () => {
  const pointer = atConnectionPoint(true);

  pointer.down(point).move({ x: 400, y: 250 });

  expect(pointer.kinds).not.toContain('connect');
});
