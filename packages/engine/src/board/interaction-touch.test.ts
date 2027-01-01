import { expect, it, vi } from 'vitest';
import { setUp } from './test-support.ts';
import { finger, neighbour } from './test-support/interaction.ts';

const pen = { pointerType: 'pen', pointerId: 5 } as const;

it.each(['pointercancel', 'pointerup'] as const)(
  'with a palm reporting %s should save the entire pen stroke',
  (end) => {
    const { interaction, intents, send } = setUp();
    interaction.setTool('stroke', false);
    send('pointerdown', 100, 100, pen);
    send('pointermove', 150, 120, pen);

    send('pointerdown', 400, 400, finger(1));
    send('pointerdown', 420, 400, finger(2));
    send(end, 400, 400, finger(1));
    send('pointerup', 200, 100, pen);

    expect(intents).toMatchObject([
      { type: 'commit', operations: [{ op: 'create', kind: 'stroke' }] },
    ]);
  },
);

it('with a palm lifted over another object should finish at the pen', () => {
  const { interaction, intents, send } = setUp(neighbour);
  interaction.setTool('connector', false);
  send('pointerdown', 600, 400, pen);
  send('pointermove', 750, 400, pen);

  send('pointerdown', 100, 100, finger(1));
  send('pointerup', 100, 100, finger(1));
  send('pointerup', 900, 400, pen);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ props: { start: { object: 'a' }, end: { object: 'b' } } }],
    },
  ]);
});

it('with a new finger for the second tap should still complete the connector', () => {
  const { interaction, intents, send } = setUp(neighbour);
  interaction.setTool('connector', false);
  send('pointerdown', 600, 400, finger(1));
  send('pointerup', 600, 400, finger(1));

  send('pointerup', 100, 100, finger(3));
  send('pointerdown', 900, 400, finger(2));
  send('pointerup', 900, 400, finger(2));

  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ props: { end: { object: 'b' } } }] },
  ]);
});

it.each(['pen', 'touch'])(
  'with the first connector tap by %s at the edge should stand still without drawing',
  (pointerType) => {
    const { interaction, viewport, surroundings, send } = setUp();
    interaction.setTool('connector', false);
    send('pointerdown', 1000, 400, { pointerType });
    send('pointerup', 1000, 400, { pointerType });
    const changed = vi.fn();
    Object.assign(surroundings, { changed });

    const moving = interaction.panAtEdge(100);

    expect(moving).toBe(false);
    expect(interaction.isWaiting).toBe(false);
    expect(viewport.camera.view.center).toEqual({ x: 0, y: 0 });
    expect(changed).not.toHaveBeenCalled();
  },
);

it('with a pen still dragging at the edge should keep moving the view', () => {
  const { interaction, viewport, send } = setUp();
  interaction.setTool('connector', false);
  send('pointerdown', 100, 100, pen);
  send('pointermove', 1000, 400, pen);
  send('pointerdown', 500, 300, finger(1));

  const moving = interaction.panAtEdge(100);

  expect(moving).toBe(true);
  expect(viewport.camera.view.center.x).toBe(90);
});

it('with a connector dropped from the toolbar should wait at the edge', () => {
  const { interaction, settings, send } = setUp();
  interaction.beginPlacing(settings.templates.connector, 5);
  send('pointermove', 1000, 400, pen);
  send('pointerup', 1000, 400, pen);

  expect(interaction.panAtEdge(100)).toBe(false);
  expect(interaction.gesture).toBe('connect');
});

it.each(['pointerup', 'pointercancel'] as const)(
  'with a pen ending by %s should let a finger select again after a pause',
  (end) => {
    const { selection, send } = setUp();
    send('pointerdown', 100, 100, { ...pen, timeStamp: 100 });
    send(end, 100, 100, { ...pen, timeStamp: 200 });

    send('pointerdown', 550, 350, { ...finger(1), timeStamp: 800 });
    send('pointerup', 550, 350, { ...finger(1), timeStamp: 850 });

    expect(selection.ids).toEqual(['a']);
  },
);

/** A board on which the pen has just drawn or wiped from 100 to 200 on the screen, until 300 ms. */
function setUpAfterPen(tool: 'stroke' | 'eraser'): ReturnType<typeof setUp> {
  const board = setUp();
  board.interaction.setTool(tool, true);
  board.send('pointerdown', 100, 100, { ...pen, timeStamp: 100 });
  board.send('pointerup', 200, 100, { ...pen, timeStamp: 300 });
  board.intents.length = 0;
  return board;
}

it('ZFL-01 AK3: with a hand laid down long after a pen stroke should draw nothing', () => {
  const { intents, viewport, send } = setUpAfterPen('stroke');
  send('pointermove', 210, 100, { ...pen, timeStamp: 850 });

  send('pointerdown', 550, 350, { ...finger(1), timeStamp: 900 });
  send('pointermove', 553, 352, { ...finger(1), timeStamp: 1100 });
  send('pointerup', 553, 352, { ...finger(1), timeStamp: 1400 });

  expect(intents).toEqual([]);
  expect(viewport.camera.view.center).toEqual({ x: 0, y: 0 });
});

it.each(['stroke', 'eraser'] as const)(
  'ZFL-01 AK3: with the %s used by a pen should move the view with a finger, however late',
  (tool) => {
    const { interaction, intents, viewport, send } = setUpAfterPen(tool);

    send('pointerdown', 550, 350, { ...finger(1), timeStamp: 60_000 });
    const { gesture } = interaction;
    send('pointermove', 600, 350, { ...finger(1), timeStamp: 60_050 });
    send('pointerup', 600, 350, { ...finger(1), timeStamp: 60_100 });

    expect(gesture).toBe('pan');
    expect(intents).toEqual([]);
    expect(viewport.camera.view.center.x).toBe(-50);
  },
);

it('ZFL-01 AK3: with two fingers after a pen stroke and a pause should zoom', () => {
  const { viewport, send } = setUpAfterPen('stroke');

  send('pointerdown', 400, 300, { ...finger(1), timeStamp: 900 });
  send('pointerdown', 600, 300, { ...finger(2), timeStamp: 910 });
  send('pointermove', 800, 300, { ...finger(2), timeStamp: 950 });

  expect(viewport.camera.view.zoom).toBe(2);
});

it('with the tool chosen again after a pen stroke should let a finger draw', () => {
  const { interaction, intents, send } = setUpAfterPen('stroke');

  interaction.setTool('stroke', true);
  send('pointerdown', 100, 200, { ...finger(1), timeStamp: 900 });
  send('pointerup', 200, 200, { ...finger(1), timeStamp: 950 });

  expect(intents.map(({ type }) => type)).toEqual(['commit']);
});

it('with no pen used so far should draw with a finger', () => {
  const { interaction, intents, send } = setUp();
  interaction.setTool('stroke', false);

  send('pointerdown', 100, 200, finger(1));
  send('pointerup', 200, 200, finger(1));

  expect(intents.map(({ type }) => type)).toEqual(['commit']);
});

it('with a cancelled touch while writing should keep the text open', () => {
  const { surroundings, intents, send } = setUp();
  Object.assign(surroundings, { writing: 'a' });

  send('pointerdown', 100, 100, finger(1));
  send('pointercancel', 100, 100, finger(1));

  expect(intents).toEqual([]);
});

it('with a finger tapping while writing should end the text on release', () => {
  const { surroundings, intents, send } = setUp();
  Object.assign(surroundings, { writing: 'a' });
  send('pointerdown', 100, 100, finger(1));
  const before = [...intents];

  send('pointerup', 100, 100, finger(1));

  expect(before).toEqual([]);
  expect(intents).toEqual([{ type: 'stop_writing' }]);
});
it('with the palm on the board before the pen should draw with the pen alone', () => {
  const { interaction, intents, send } = setUp();
  interaction.setTool('stroke', false);
  send('pointerdown', 400, 400, finger(1));

  send('pointerdown', 100, 100, pen);
  send('pointermove', 150, 120, pen);
  send('pointerup', 400, 400, finger(1));
  send('pointerup', 200, 100, pen);

  const strokes = intents.filter(({ type }) => type === 'commit');
  expect(strokes).toMatchObject([{ operations: [{ op: 'create', props: { x: -400, y: -200 } }] }]);
});

it('with a palm beside the pen that still draws should keep the text open', () => {
  const { surroundings, intents, send } = setUp();
  send('pointerdown', 100, 100, pen);
  Object.assign(surroundings, { writing: 'a' });

  send('pointerdown', 400, 400, finger(1));
  send('pointerup', 400, 400, finger(1));

  expect(intents.filter(({ type }) => type === 'stop_writing')).toEqual([]);
});

it.each([
  ['during the stroke', 150],
  ['right after the stroke', 400],
] as const)('with a palm put down %s should do nothing until it is lifted', (_when, timeStamp) => {
  const { interaction, viewport, intents, send } = setUp();
  interaction.setTool('stroke', false);
  const palm = [
    ['pointerdown', 550, 350, { ...finger(1), timeStamp }],
    ['pointerdown', 590, 350, { ...finger(2), timeStamp: timeStamp + 10 }],
    ['pointermove', 594, 353, { ...finger(2), timeStamp: 1500 }],
    ['pointermove', 554, 353, { ...finger(1), timeStamp: 2000 }],
    ['pointerup', 554, 353, { ...finger(1), timeStamp: 3000 }],
    ['pointerup', 594, 353, { ...finger(2), timeStamp: 3010 }],
  ] as const;
  const events = [
    ['pointerdown', 100, 100, { ...pen, timeStamp: 100 }],
    ['pointerup', 200, 100, { ...pen, timeStamp: 300 }],
    ...palm,
  ] as const;

  const inOrder = events.toSorted((a, b) => a[3].timeStamp - b[3].timeStamp);
  for (const [type, x, y, init] of inOrder) send(type, x, y, init);
  interaction.wait(3500);

  expect(intents.map(({ type }) => type)).toEqual(['commit']);
  expect(viewport.camera.view).toMatchObject({ center: { x: 0, y: 0 }, zoom: 1 });
});

it('with a palm resting since the last stroke should let the pen draw the next one', () => {
  const { interaction, intents, send } = setUp();
  interaction.setTool('stroke', false);
  send('pointerdown', 100, 100, { ...pen, timeStamp: 100 });
  send('pointerup', 200, 100, { ...pen, timeStamp: 300 });
  send('pointerdown', 550, 350, { ...finger(1), timeStamp: 400 });

  send('pointerdown', 100, 200, { ...pen, timeStamp: 2000 });
  send('pointerup', 550, 350, { ...finger(1), timeStamp: 2100 });
  send('pointerup', 200, 200, { ...pen, timeStamp: 2200 });

  expect(intents.map(({ type }) => type)).toEqual(['commit', 'commit']);
});
