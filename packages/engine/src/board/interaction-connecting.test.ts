import { expect, it } from 'vitest';
import { looseObject, testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';
import { rightPoint, neighbour } from './test-support/interaction.ts';

it('OBJ-14 AK4: with the pointer close to an object should show its connection points', () => {
  const { interaction, send } = setUp();

  const shown = ([[600, 400], rightPoint, [900, 550]] as const).map(([x, y]) => {
    send('pointermove', x, y);
    return interaction.connectionPoints.length;
  });

  expect(shown).toEqual([4, 4, 0]);
});

it('OBJ-14 AK4: with the connector tool should show the points of an object instead of a line to place', () => {
  const { interaction, send } = setUp();
  interaction.setTool('connector', false);

  const shown = ([[600, 400], rightPoint, [900, 550]] as const).map(([x, y]) => {
    send('pointermove', x, y);
    return [interaction.connectionPoints.length, interaction.waiting !== null];
  });

  expect(shown).toEqual([
    [4, false],
    [4, false],
    [0, true],
  ]);
});

it('OBJ-14 AK4: with the connector tool should begin at the side whose point is dragged', () => {
  const { interaction, intents, send } = setUp(neighbour);
  interaction.setTool('connector', false);
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420);
  send('pointerup', 900, 420);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ props: { start: { object: 'a', anchor: { x: 1, y: 0.5 } } } }],
    },
  ]);
});

it('OBJ-14 AK4: with a point dragged onto another object should connect both in one step', () => {
  const { selection, intents, send } = setUp(neighbour);
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420);
  send('pointerup', 900, 420);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [
        {
          op: 'create',
          kind: 'connector',
          props: {
            start: { object: 'a', anchor: { x: 1, y: 0.5 }, x: 200, y: 100 },
            end: { object: 'b', anchor: null, x: 300, y: 100 },
          },
        },
      ],
    },
  ]);
  expect(selection.ids).toEqual(['new-1']);
});

it('OBJ-04 AK3: with a point being dragged should show the connector on the way', () => {
  const { interaction, scene, intents, send } = setUp(neighbour);
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 760, 560);

  expect(interaction.gesture).toBe('connect');
  expect(scene.get('new-1')?.way.at(-1)?.slice(-2)).toEqual([260, 260]);
  expect(intents).toEqual([]);
});

it.each([
  ['nothing in the way', []],
  ['a note in the way', [testObject('d', 'note', { x: 300, y: 0 })]],
])(
  'OBJ-04 AK3: with %s should save the connector as the preview has shown it',
  (...[, between]) => {
    const { scene, settings, intents, send } = setUp(
      testObject('b', 'note', { x: 600 }),
      ...between,
    );
    const { templates } = settings;
    const elbow = { ...templates.connector.props, route: 'elbow' } as const;
    settings.templates = { ...templates, connector: { kind: 'connector', props: elbow } };
    send('pointermove', ...rightPoint);
    send('pointerdown', ...rightPoint);
    send('pointermove', 1000, 460);
    send('pointermove', 1200, 400);
    scene.route(Infinity);
    const shown = scene.get('new-1')?.way;

    send('pointerup', 1200, 400);
    scene.route(Infinity);

    expect(intents.map(({ type }) => type)).toEqual(['commit']);
    expect(shown?.length).toBeGreaterThan(between.length === 0 ? 1 : 2);
    expect(scene.get('new-1')?.way).toEqual(shown);
  },
);

it('OBJ-04 AK4: with nothing below should ask what to put there, and save nothing yet', () => {
  const { scene, intents, send } = setUp();
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420);
  send('pointerup', 900, 420);

  expect(intents).toMatchObject([
    {
      type: 'offer_target',
      at: { x: 900, y: 420 },
      from: 'a',
      connector: { op: 'create', props: { end: { object: null, x: 400, y: 120 } } },
    },
  ]);
  expect(scene.get('new-1')).toBeUndefined();
});

it('OBJ-04 AK23: with Shift held should end a new connector at a multiple of 45 degrees', () => {
  const { intents, send } = setUp();
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420, { shiftKey: true });
  send('pointerup', 900, 420, { shiftKey: true });

  // The line begins at 200, 100 on the board.
  expect(intents).toMatchObject([
    { type: 'offer_target', connector: { props: { end: { object: null, x: 400, y: 100 } } } },
  ]);
});

it('OBJ-04 AK23: with Shift held above an object should dock there as usual', () => {
  const { intents, send } = setUp(neighbour);
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 470, { shiftKey: true });
  send('pointerup', 900, 470, { shiftKey: true });

  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ props: { end: { object: 'b', anchor: null } } }] },
  ]);
});

it.each([
  ['close to the right', 1000, 440],
  ['between two sides', 750, 260],
  ['above', 640, 100],
  ['at the lower left', 420, 610],
])(
  'OBJ-04 AK23: with a line that finds its side by itself and an end %s should run in steps',
  (...[, x, y]) => {
    const [start, end] = [
      { object: 'a', anchor: null, x: 100, y: 100 },
      { object: null, anchor: null, x: 100, y: -200 },
    ];
    const line = { ...connectorLook, route: 'straight', start, end };
    const { scene, selection, send } = setUp(looseObject('c', 'connector', line));
    selection.set(['c'], 'pointer');

    send('pointerdown', 600, 100);
    send('pointermove', x, y, { shiftKey: true });

    const way = scene.get('c')?.way ?? [];
    const [from, to] = [way[0], way.at(-1)].map((command) => command?.slice(-2).map(Number));
    const [across, down] = [0, 1].map((axis) => (to?.[axis] ?? NaN) - (from?.[axis] ?? NaN));
    const eighths = Math.atan2(down ?? NaN, across ?? NaN) / (Math.PI / 4);
    expect(eighths).toBeCloseTo(Math.round(eighths), 2);
  },
);

it('OBJ-04 AK9: with a click on a point should add the same note, connected and open', () => {
  const { selection, intents, send } = setUp();
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointerup', ...rightPoint);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [
        { op: 'create', object: 'new-1', kind: 'note', props: { x: 280, y: 0, color: 'straw' } },
        {
          op: 'create',
          kind: 'connector',
          props: { start: { object: 'a' }, end: { object: 'new-1', x: 280, y: 100 } },
        },
      ],
      select: ['new-1'],
    },
    { type: 'write', object: { id: 'new-1' } },
  ]);
  expect(selection.ids).toEqual(['new-1']);
});

it.each([
  [50, 0],
  [149, 0],
  [150, 1],
  [500, 1],
])(
  'OBJ-14 AK4: with a press %i ms after a point has appeared should add %i objects',
  (after, commits) => {
    const { intents, send } = setUp();
    send('pointermove', ...rightPoint, { timeStamp: 1000 });

    send('pointerdown', ...rightPoint, { timeStamp: 1000 + after });
    send('pointerup', ...rightPoint, { timeStamp: 1010 + after });

    expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(commits);
  },
);

it('OBJ-14 AK4: with a point moved below the pointer by the wheel should not take a press at once', () => {
  const { intents, send, sendToHost } = setUp();
  send('pointermove', ...rightPoint);
  sendToHost('wheel', { deltaX: 0, deltaY: 0, deltaMode: 0 });

  send('pointerdown', ...rightPoint);
  send('pointerup', ...rightPoint);

  expect(intents.filter(({ type }) => type === 'commit')).toEqual([]);
});

it('OBJ-14 AK4: with a selected object should take a press on its points at any time', () => {
  const { selection, intents, send } = setUp();
  selection.set(['a'], 'pointer');
  send('pointermove', ...rightPoint, { timeStamp: 1000 });

  send('pointerdown', ...rightPoint, { timeStamp: 1001 });
  send('pointerup', ...rightPoint, { timeStamp: 1010 });

  expect(intents[0]).toMatchObject({ type: 'commit' });
});

it.each(['note', 'shape'] as const)(
  'OBJ-04 AK9, OBJ-14 AK12: with somebody in charge of a %s should put nobody in charge of the next one',
  (kind) => {
    const { interaction, selection, intents } = setUp(testObject('b', kind, { assignee: 'p' }));
    selection.set(['b'], 'keyboard');

    interaction.run({ type: 'follow', side: 'bottom' });

    expect(intents[0]).toMatchObject({ operations: [{ op: 'create', kind }, {}] });
    expect(intents[0]).not.toHaveProperty('operations.0.props.assignee');
  },
);

it('OBJ-04 AK9: with the place taken should go on in the same direction', () => {
  const { intents, send } = setUp(testObject('b', 'note', { x: 280 }));
  send('pointermove', 600, 400);
  send('pointermove', ...rightPoint);

  send('pointerdown', ...rightPoint);
  send('pointerup', ...rightPoint);

  expect(intents[0]).toMatchObject({ operations: [{ props: { x: 560, y: 0 } }, {}] });
});

it('OBJ-04 AK9: with several clicks on the same point should spread the branches', () => {
  const { selection, interaction, intents } = setUp();

  selection.set(['a'], 'keyboard');
  interaction.run({ type: 'follow', side: 'right' });
  selection.set(['a'], 'keyboard');
  interaction.run({ type: 'follow', side: 'right' });
  selection.set(['a'], 'keyboard');
  interaction.run({ type: 'follow', side: 'right' });

  const commits = intents.filter(({ type }) => type === 'commit');
  expect(commits).toMatchObject([
    { operations: [{ props: { x: 280, y: 0 } }, { props: { start: { object: 'a' } } }] },
    { operations: [{ props: { x: 280, y: 280 } }, { props: { start: { object: 'a' } } }] },
    { operations: [{ props: { x: 280, y: -280 } }, { props: { start: { object: 'a' } } }] },
  ]);
});

it('OBJ-04 AK14: with several objects selected should add nothing', () => {
  const { interaction, selection, intents } = setUp(neighbour);
  selection.set(['a', 'b'], 'keyboard');

  interaction.run({ type: 'follow', side: 'right' });

  expect(intents).toEqual([]);
});

it('OBJ-04 AK9, AK8: with the command should follow the selected object without a pointer', () => {
  const { interaction, selection, intents } = setUp();
  selection.set(['a'], 'keyboard');

  interaction.run({ type: 'follow', side: 'bottom' });

  expect(intents[0]).toMatchObject({ operations: [{ props: { x: 0, y: 280 } }, {}] });
});

it('OBJ-04 AK4: with a kind that cannot be repeated should ask what comes next', () => {
  const { interaction, selection, intents } = setUp(testObject('t', 'text', { y: 400 }, 'Hallo'));
  selection.set(['t'], 'keyboard');

  interaction.run({ type: 'follow', side: 'right' });

  expect(intents).toMatchObject([{ type: 'offer_target', from: 't' }]);
});

it('OBJ-14 AK10: with the tool should connect what lies at both ends, and then select again', () => {
  const { interaction, intents, send } = setUp(neighbour);
  interaction.setTool('connector', false);

  send('pointerdown', 600, 400);
  send('pointermove', 700, 410);
  send('pointerup', 900, 400);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ props: { start: { object: 'a' }, end: { object: 'b' } } }],
    },
  ]);
  expect(interaction.tool).toBe('select');
});

it('with the tool and no object at either end should save a free connector', () => {
  const { interaction, intents, send } = setUp();
  interaction.setTool('connector', false);

  send('pointerdown', 100, 100);
  send('pointermove', 200, 150);
  send('pointerup', 300, 200);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ props: { start: { object: null }, end: { object: null } } }],
    },
  ]);
});

it('OBJ-04 AK6: with the keyboard should connect to the object reached next', () => {
  const { interaction, selection, intents } = setUp(neighbour);
  interaction.startConnecting('a');
  selection.focus = 'b';

  interaction.run({ type: 'open_focused' });

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ props: { start: { object: 'a' }, end: { object: 'b' } } }],
    },
  ]);
  expect(interaction.gesture).toBe('none');
});

it('OBJ-14 AK4: with someone writing should hide handles and points', () => {
  const { interaction, selection, surroundings } = setUp();
  selection.set(['a'], 'pointer');

  const shown = [null, 'a'].map((writing) => {
    Object.assign(surroundings, { writing });
    return [interaction.resizable !== null, interaction.connectionPoints.length];
  });

  expect(shown).toEqual([
    [true, 4],
    [false, 0],
  ]);
});

it('OBJ-14 AK4: with another note where a point would be should not show the point and choose the note', () => {
  const { interaction, selection, intents, send } = setUp(testObject('b', 'note', { x: 210 }));
  selection.set(['a'], 'pointer');
  const sides = interaction.connectionPoints.map(({ side }) => side);

  send('pointerdown', ...rightPoint);
  send('pointerup', ...rightPoint);

  expect(sides.toSorted()).toEqual(['bottom', 'left', 'top']);
  expect(selection.ids).toEqual(['b']);
  expect(intents).toEqual([]);
});

it('OBJ-14 AK4: with a press on a note close to a free point should choose the note', () => {
  const { interaction, selection, send } = setUp(testObject('b', 'note', { x: 226 }));
  selection.set(['a'], 'pointer');
  const { length } = interaction.connectionPoints;

  send('pointerdown', 728, 400);
  send('pointerup', 728, 400);

  expect(length).toBe(4);
  expect(selection.ids).toEqual(['b']);
});
