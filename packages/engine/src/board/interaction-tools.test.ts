import { expect, it } from 'vitest';
import { connectorLook, setUp } from './test-support.ts';
import { rightPoint, neighbour, setUpBent, setUpTool } from './test-support/interaction.ts';
import { looseObject } from '../test-support.ts';

it('OBJ-04 AK2: with an end dragged to another object should save only this end', () => {
  const [start, end] = [
    { object: 'a', anchor: null, x: 200, y: 100 },
    { object: null, anchor: null, x: 100, y: -200 },
  ];
  const line = { ...connectorLook, route: 'straight', start, end };
  const { selection, intents, send } = setUp(neighbour, looseObject('c', 'connector', line));
  selection.set(['c'], 'pointer');

  // The free end is at 600, 100 on the screen, the other note reaches from 800 to 1000.
  send('pointerdown', 600, 100);
  send('pointermove', 850, 380);
  send('pointerup', 900, 420);

  expect(intents).toHaveLength(1);
  expect(intents[0]).toMatchObject({
    operations: [{ op: 'set', object: 'c', props: { end: { object: 'b' } } }],
  });
  const [commit] = intents;
  const [operation] = commit?.type === 'commit' ? commit.operations : [];
  expect(operation?.op === 'set' && Object.keys(operation.props)).toEqual(['end']);
});

it('OBJ-04 AK10: with the middle dragged should bend the connector by as much', () => {
  const { intents, send } = setUpBent(0);

  send('pointerdown', 202, 101);
  send('pointermove', 202, 131);
  send('pointerup', 202, 141);

  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'c', props: { bend: 40 } }] },
  ]);
});

it('OBJ-04 AK10: with two clicks on the middle should let it run by itself again', () => {
  const { intents, send } = setUpBent(40);

  for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const) {
    send(type, 200, 140);
  }

  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'c', props: { bend: 0 } }] },
  ]);
});

it('ZFL-08 AK2, OBJ-14 AK8: with two objects grouped should save one group for both', () => {
  const { interaction, selection, intents } = setUp(neighbour);
  selection.set(['a', 'b'], 'keyboard');

  interaction.run({ type: 'group' });

  expect(intents).toMatchObject([
    {
      operations: [
        { object: 'a', props: { groups: ['new-1'] } },
        { object: 'b', props: { groups: ['new-1'] } },
      ],
      select: ['a', 'b'],
    },
  ]);
});

it('with no right to edit should neither show nor do anything', () => {
  const { interaction, intents, send, settings } = setUp();
  settings.readOnly = true;

  send('pointermove', ...rightPoint);
  send('pointerdown', ...rightPoint);
  send('pointerup', ...rightPoint);

  expect(interaction.connectionPoints).toEqual([]);
  expect(intents).toEqual([]);
});

it('ZUS-07 AK1: with a press on an object should name it, also without the right to edit', () => {
  const { interaction, intents, send } = setUpTool({ readOnly: true });

  send('pointerdown', 550, 350);
  send('pointerup', 550, 350);

  expect(intents).toEqual([{ type: 'comment', at: { x: 50, y: 50 }, object: 'a' }]);
  expect(interaction.tool).toBe('select');
});

it('ZUS-07 AK1: with a press beside the objects should name the place', () => {
  const { intents, send } = setUpTool();

  send('pointerdown', 100, 100);
  send('pointerup', 100, 100);

  expect(intents).toEqual([{ type: 'comment', at: { x: -400, y: -200 }, object: null }]);
});

it('ZUS-07 AK1: with the tool kept should stay ready for the next place', () => {
  const { interaction, send } = setUpTool({ keep: true });

  send('pointerdown', 550, 350);
  send('pointerup', 550, 350);

  expect(interaction.tool).toBe('comment');
});

it('with a drag should move the view and name nothing', () => {
  const { intents, viewport, send } = setUpTool();

  send('pointerdown', 550, 350);
  send('pointermove', 600, 350);
  send('pointerup', 600, 350);

  expect(viewport.camera.view.center).toEqual({ x: -50, y: 0 });
  expect(intents).toEqual([]);
});

it('OBJ-06 AK1: with a line drawn should save it, select nothing and go on', () => {
  const { interaction, selection, intents, send } = setUp();
  interaction.setTool('stroke', false);

  send('pointerdown', 100, 100);
  send('pointermove', 150, 120);
  send('pointerup', 200, 100);

  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'create', kind: 'stroke' }], select: [] },
  ]);
  expect(interaction.tool).toBe('stroke');
  expect(selection.ids).toEqual([]);
});

it('OBJ-06 AK4: with the eraser over a line should delete it only if nobody else has', () => {
  const { interaction, intents, send } = setUp();
  interaction.setTool('stroke', false);
  send('pointerdown', 100, 100);
  send('pointerup', 200, 100);
  interaction.setTool('eraser', false);

  send('pointerdown', 150, 60);
  send('pointerup', 150, 140);

  expect(intents.at(-1)).toEqual({
    type: 'commit',
    operations: [{ op: 'delete', object: 'new-1' }],
    select: [],
    onlyIf: ['new-1'],
  });
});

it('OBJ-06: with no right to edit should neither draw nor erase', () => {
  const { interaction, intents, send, settings } = setUp();
  settings.readOnly = true;

  for (const tool of ['stroke', 'eraser'] as const) {
    interaction.setTool(tool, false);
    send('pointerdown', 100, 100);
    send('pointerup', 200, 100);
  }

  expect(intents.filter(({ type }) => type === 'commit')).toEqual([]);
});
