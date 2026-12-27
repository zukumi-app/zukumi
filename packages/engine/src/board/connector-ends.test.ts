import type { BoardObject, ConnectorEnd, Id, ObjectOf, Operation, Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';

type Look = Partial<ObjectOf<'connector'>['props']>;

/** Reaches from 800, 200 to 1000, 400 on the screen. The note "a" does so from 500, 300 to 700, 500. */
const target = testObject('b', 'note', { x: 300, y: -100 });
const at = (object: Id | null, anchor: Point | null, x = 0, y = 0): ConnectorEnd => ({
  object,
  anchor,
  x,
  y,
});
const LEFT = { x: 0, y: 0.5 };

function connector(start: ConnectorEnd, end: ConnectorEnd, look: Look = {}): BoardObject {
  return testObject('c', 'connector', { ...connectorLook, route: 'straight', start, end, ...look });
}

/** Leads from the note "a" to the note "b". */
function setUpConnected(anchor: Point | null = LEFT, look: Look = {}) {
  const board = setUp(target, connector(at('a', null), at('b', anchor), look));
  board.selection.set(['c'], 'pointer');
  return board;
}

type Board = ReturnType<typeof setUp>;

/** Takes the end that is at 800, 300 on the screen to another place. */
function lead({ send }: Board, x: number, y: number, keys: Partial<PointerEvent> = {}): void {
  send('pointerdown', 800, 300);
  send('pointermove', 820, 330, keys);
  send('pointermove', x, y, keys);
}

const saved = ({ intents }: Board): Operation[] =>
  intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
const savedEnd = (board: Board): unknown => {
  const [operation] = saved(board);
  return operation?.op === 'set' ? operation.props.end : undefined;
};

describe('leading an end to an object', () => {
  it('OBJ-04 AK11: with a fixed end let go in the middle should find its side by itself', () => {
    const board = setUpConnected();

    lead(board, 900, 310);
    board.send('pointerup', 900, 310);

    expect(savedEnd(board)).toMatchObject({ object: 'b', anchor: null });
  });

  it('OBJ-04 AK11: with an automatic end let go at the edge should stay at this place', () => {
    const board = setUpConnected(null);

    lead(board, 806, 250);
    board.send('pointerup', 806, 250);

    expect(savedEnd(board)).toEqual({ object: 'b', anchor: { x: 0, y: 0.25 }, x: 300, y: -50 });
  });

  it.each([
    ['close to the middle of a side', 803, 304, false, { x: 0, y: 0.5 }],
    ['a few pixels further', 803, 306, false, { x: 0, y: 0.53 }],
    ['close to the middle with Ctrl', 803, 304, true, { x: 0, y: 0.52 }],
    ['close to a corner', 803, 203, false, { x: 0, y: 0 }],
    ['outside of the edge', 790, 250, false, { x: 0, y: 0.25 }],
  ])('OBJ-04 AK12: with an end let go %s should snap only lightly', (_, x, y, ctrlKey, anchor) => {
    const board = setUpConnected(null);

    lead(board, x, y, { ctrlKey });
    board.send('pointerup', x, y, { ctrlKey });

    expect(savedEnd(board)).toMatchObject({ object: 'b', anchor });
  });

  it.each([
    ['its middle', 0, null],
    ['its edge', -14, { x: 0, y: 0.5 }],
  ])('OBJ-04 AK11: with a tiny note should still tell %s', (_, beside, anchor) => {
    // At this zoom the note is 35 pixels wide.
    const small = testObject('b', 'note', { x: 300, y: -100, scale: 0.7 });
    const board = setUp(small, connector(at('a', null), at('b', null)));
    board.selection.set(['c'], 'pointer');
    board.viewport.camera.zoom(0.25, { x: 500, y: 300 });
    const [x, y] = [500 + 370 / 4 + beside, 300 - 30 / 4];

    board.send('pointerdown', 575, 292.5);
    board.send('pointermove', 600, 320);
    board.send('pointermove', x, y);
    board.send('pointerup', x, y);

    expect(savedEnd(board)).toMatchObject({ object: 'b', anchor });
  });

  it('OBJ-04 AK12: with an ellipse should touch its outline, not the box around it', () => {
    const ellipse = testObject('b', 'shape', {
      variant: 'ellipse',
      x: 300,
      y: -100,
      width: 200,
      height: 200,
    });
    const board = setUp(ellipse, connector(at('a', null), at('b', null)));
    board.selection.set(['c'], 'pointer');

    lead(board, 830, 230);
    board.send('pointerup', 830, 230);

    const { x, y } = savedEnd(board) as Point;
    expect(Math.hypot(x - 400, y)).toBeCloseTo(100, 0);
  });

  it.each([
    ['the whole object while it is automatic', 900, 310, { object: 'b', at: null }],
    ['the place while it is chosen', 806, 250, { object: 'b', at: { x: 300, y: -50 } }],
    ['nothing over the empty board', 750, 100, null],
  ])('OBJ-04 AK11: with an end on its way should show %s', (_, x, y, docking) => {
    const board = setUpConnected();

    lead(board, x, y);

    expect(board.interaction.docking).toEqual(docking);
  });

  it('OBJ-04 AK11: with the end let go should show neither any longer', () => {
    const board = setUpConnected();

    lead(board, 900, 310);
    board.send('pointerup', 900, 310);

    expect(board.interaction.docking).toBeNull();
  });
});

describe('moving an end with the keyboard', () => {
  it.each([
    [
      { dx: 0, dy: 1 },
      { x: 0, y: 0.505 },
    ],
    [
      { dx: 0, dy: -10 },
      { x: 0, y: 0.45 },
    ],
  ])('OBJ-04 AK12: with an end clicked and %o should move it along the edge', (by, anchor) => {
    const board = setUpConnected();
    board.send('pointerdown', 800, 300);
    board.send('pointerup', 800, 300);

    board.interaction.run({ type: 'nudge', ...by });

    expect(savedEnd(board)).toMatchObject({ object: 'b', anchor });
    expect(board.interaction.chosenEnd).toBe('end');
  });

  it('OBJ-04 AK12: with the end at a corner should go on along the next side', () => {
    const board = setUpConnected({ x: 0, y: 0 });
    board.interaction.run({ type: 'choose_end', end: 'end' });

    board.interaction.run({ type: 'nudge', dx: 10, dy: 0 });

    expect(savedEnd(board)).toMatchObject({ anchor: { x: 0.05, y: 0 } });
  });

  it('OBJ-04 AK12: with a direction away from the edge should save nothing', () => {
    const board = setUpConnected();
    board.interaction.run({ type: 'choose_end', end: 'end' });

    board.interaction.run({ type: 'nudge', dx: -1, dy: 0 });

    expect(board.intents).toEqual([]);
  });

  it('OBJ-04 AK12: with a free end should move it anywhere', () => {
    const board = setUp(connector(at('a', null), at(null, null, 400, 50)));
    board.selection.set(['c'], 'pointer');
    board.interaction.run({ type: 'choose_end', end: 'end' });

    board.interaction.run({ type: 'nudge', dx: 1, dy: 0 });

    expect(savedEnd(board)).toEqual({ object: null, anchor: null, x: 401, y: 50 });
  });

  it('OBJ-04 AK12: with Escape should let go of the end before the selection', () => {
    const board = setUpConnected();
    board.interaction.run({ type: 'choose_end', end: 'start' });

    board.interaction.run({ type: 'cancel' });

    expect(board.interaction.chosenEnd).toBeNull();
    expect(board.selection.ids).toEqual(['c']);
  });

  it('OBJ-04 AK12: with something else selected should move that again', () => {
    const board = setUpConnected();
    board.interaction.run({ type: 'choose_end', end: 'end' });
    board.selection.set(['b'], 'keyboard');

    board.interaction.run({ type: 'nudge', dx: 1, dy: 0 });

    expect(saved(board)).toEqual([{ op: 'set', object: 'b', props: { x: 301, y: -100 } }]);
  });
});

describe('ends that find their place by themselves', () => {
  it('OBJ-04 AK11: with a double click on a fixed end should loosen it', () => {
    const board = setUpConnected();

    for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup']) {
      board.send(type, 800, 300);
    }

    expect(savedEnd(board)).toMatchObject({ object: 'b', anchor: null });
  });

  it('OBJ-04 AK11: with the command should loosen both ends in one step', () => {
    const board = setUp(target, connector(at('a', { x: 1, y: 0.2 }), at('b', LEFT)));
    board.selection.set(['c'], 'keyboard');

    board.interaction.run({ type: 'loosen_ends' });

    expect(saved(board)).toMatchObject([
      { op: 'set', object: 'c', props: { start: { anchor: null }, end: { anchor: null } } },
    ]);
  });

  it('OBJ-04 AK11: with ends that are automatic already should save nothing', () => {
    const board = setUpConnected(null);

    board.interaction.run({ type: 'loosen_ends' });

    expect(board.intents).toEqual([]);
  });
});

describe('leading the other way', () => {
  it('OBJ-04 AK13: with several connectors should swap the tips of all of them in one step', () => {
    const [start, end] = [at('a', null), at('b', LEFT)];
    const dotted = { startTip: 'dot', endTip: 'triangle' } as const;
    const second = { ...connector(end, at(null, null, 9, 9), dotted), id: 'd' };
    const board = setUp(target, connector(start, end), second);
    board.selection.set(['c', 'd', 'b'], 'pointer');

    board.interaction.run({ type: 'reverse' });

    expect(board.intents).toHaveLength(1);
    expect(saved(board)).toEqual([
      { op: 'set', object: 'c', props: { startTip: 'arrow', endTip: 'none' } },
      { op: 'set', object: 'd', props: { startTip: 'triangle', endTip: 'dot' } },
    ]);
  });

  it.each(['none', 'arrow'] as const)(
    'OBJ-04 AK13: with the same tip (%s) at both ends should save nothing',
    (tip) => {
      const board = setUpConnected(LEFT, { startTip: tip, endTip: tip });

      board.interaction.run({ type: 'reverse' });

      expect(board.intents).toEqual([]);
    },
  );

  it('ZFL-09 AK1: with a locked connector should leave it as it is', () => {
    const board = setUpConnected(LEFT, { locked: true });

    board.interaction.run({ type: 'reverse' });

    expect(board.intents).toEqual([]);
  });
});
