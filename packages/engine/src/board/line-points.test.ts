import type { ConnectorProps, Operation, Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { looseObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';
import { splitOperations } from './steps.ts';
import { setUpBent } from './test-support/interaction.ts';

type Board = ReturnType<typeof setUp>;
type Look = Partial<ConnectorProps>;

/** Runs level from 100, 100 to 300, 100 on the screen. */
function setUpLine(look: Look): Board {
  const [start, end] = [-400, -200].map((x) => ({ object: null, anchor: null, x, y: -200 }));
  const board = setUp(looseObject('c', 'connector', { ...connectorLook, start, end, ...look }));
  board.selection.set(['c'], 'pointer');
  return board;
}

/** Halfway along, this much below the line. */
const below = (y: number): ConnectorProps['points'] => [{ at: 0.5, x: 0, y }];

function drag({ send }: Board, from: Point, to: Point): void {
  send('pointerdown', from.x, from.y);
  send('pointermove', (from.x + to.x) / 2, (from.y + to.y) / 2);
  send('pointermove', to.x, to.y);
  send('pointerup', to.x, to.y);
}

function saved({ intents }: Board): unknown[] {
  const operations = intents.flatMap((intent): readonly Operation[] =>
    intent.type === 'commit' ? intent.operations : [],
  );
  return operations.map((operation) => (operation.op === 'set' ? operation.props : operation.op));
}

const middle = { x: 200, y: 100 };

describe.each(['straight', 'curved', 'elbow'] as const)('with a %s connector', (route) => {
  it('OBJ-04 AK10: with its middle dragged should lead it through this place', () => {
    const board = setUpLine({ route });

    drag(board, middle, { x: 240, y: 150 });

    expect(saved(board)).toEqual([{ points: [{ at: 0.7, x: 0, y: 50 }] }]);
  });

  it('OBJ-04 AK10: with a point dragged onto the straight line should take it away', () => {
    const board = setUpLine({ route, points: below(60) });

    drag(board, { x: 200, y: 160 }, { x: 230, y: 103 });

    expect(saved(board)).toEqual([{ points: [] }]);
  });

  it('OBJ-04 AK10: with a chosen point and "Delete" should delete only the point', () => {
    const board = setUpLine({ route, points: below(60) });
    board.send('pointerdown', 200, 160);
    board.send('pointerup', 200, 160);

    board.interaction.run({ type: 'delete' });

    expect(saved(board)).toEqual([{ points: [], bend: 0 }]);
  });
});

it('OBJ-04 AK10: with the middle dragged only a little should change nothing', () => {
  const board = setUpLine({ route: 'straight' });

  drag(board, middle, { x: 230, y: 104 });

  expect(saved(board)).toEqual([]);
});

it('OBJ-04 AK10: with a gap beside a point dragged should add another one in its place', () => {
  const board = setUpLine({ route: 'straight', points: below(80) });

  // Halfway between the point and the end.
  drag(board, { x: 250, y: 140 }, { x: 280, y: 200 });

  expect(saved(board)).toEqual([
    {
      points: [
        { at: 0.5, x: 0, y: 80 },
        { at: 0.9, x: 0, y: 100 },
      ],
    },
  ]);
});

it('OBJ-04 AK10: with a bent connector should turn the bend into a point', () => {
  const board = setUpBent(40);

  drag(board, { x: 200, y: 140 }, { x: 240, y: 170 });

  expect(saved(board)).toEqual([{ points: [{ at: 0.7, x: 0, y: 70 }], bend: 0 }]);
});

it('OBJ-04 AK10: with two clicks on the point of a bend should let it run by itself again', () => {
  const board = setUpBent(40);

  for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const) {
    board.send(type, 200, 140);
  }

  expect(saved(board)).toEqual([{ points: [], bend: 0 }]);
});

it('OBJ-04 AK10: with a chosen point and an arrow key should move only the point', () => {
  const board = setUpLine({ route: 'straight', points: below(60) });
  board.send('pointerdown', 200, 160);
  board.send('pointerup', 200, 160);

  board.interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(saved(board)).toEqual([{ points: [{ at: 0.55, x: 0, y: 60 }], bend: 0 }]);
  expect(board.interaction.chosenGrip).toBe('point-0');
});

it('OBJ-04 AK10: with an end led elsewhere should leave the points where they are', () => {
  const board = setUpLine({ route: 'straight', points: below(60) });

  drag(board, { x: 300, y: 100 }, { x: 500, y: 100 });

  expect(saved(board)).toMatchObject([{ points: [{ at: 0.25, x: 0, y: 60 }] }]);
});

it('OBJ-04 AK10: with the connector moved should keep its points as they are', () => {
  const board = setUpLine({ route: 'straight', points: below(60) });

  board.interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(saved(board)).toMatchObject([{ start: { x: -390 }, end: { x: -190 } }]);
  expect(saved(board)[0]).not.toHaveProperty('points');
});

it('OBJ-04 AK10: with a step put on the line should leave each half the points it had', () => {
  const points = [
    { at: 0.2, x: 0, y: 60 },
    { at: 0.8, x: 0, y: 60 },
  ];
  const board = setUpLine({ route: 'straight', points });
  const cut = { at: 0.5, from: 0.45, to: 0.55 };
  const step = { object: 'new', middle: { x: -300, y: -140 }, cut };

  const { operations } = splitOperations(board.scene, 'c', step, { newId: () => 'second' });

  expect(operations).toMatchObject([
    { op: 'set', object: 'c', props: { points: [{}], bend: 0 } },
    { op: 'create', object: 'second', props: { points: [{}] } },
  ]);
});
