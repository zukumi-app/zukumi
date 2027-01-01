import { expect, it } from 'vitest';
import { looseObject, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';
import { other } from './test-support/interaction.ts';

it('OBJ-04 AK7: with the object at a fixed end deleted should leave the connector with a free end', () => {
  const start = { object: 'a', anchor: null, x: 0, y: 0 };
  const end = { object: 'b', anchor: { x: 0, y: 0.5 }, x: 0, y: 0 };
  const { interaction, selection, intents } = setUp(
    testObject('b', 'note', { x: 400 }),
    looseObject('c', 'connector', { start, end }),
  );
  selection.set(['b'], 'keyboard');

  interaction.run({ type: 'delete' });

  const free = { object: null, anchor: null, x: 400, y: 100 };
  expect(intents).toEqual([
    {
      type: 'commit',
      operations: [
        { op: 'set', object: 'c', props: { end: free } },
        { op: 'delete', object: 'b' },
      ],
      select: [],
    },
  ]);
});

it('ZFL-07 AK1, AK3: with an edge close to a neighbour should save it exactly in line', () => {
  const { interaction, intents, send } = setUp(other);

  send('pointerdown', 600, 400);
  send('pointermove', 897, 500);
  const { guides } = interaction;
  send('pointerup', 897, 500);

  // Notes of the same size line up with both sides and the middle.
  expect(guides.map(({ axis, at }) => [axis, at])).toEqual([
    ['x', 300],
    ['x', 500],
    ['x', 400],
  ]);
  expect(intents).toMatchObject([{ operations: [{ object: 'a', props: { x: 300, y: 100 } }] }]);
  expect(interaction.guides).toEqual([]);
});

it('ZFL-07 AK2: with Ctrl held should save where the pointer let go', () => {
  const { intents, send } = setUp(other);

  send('pointerdown', 600, 400);
  send('pointermove', 897, 500, { ctrlKey: true });
  send('pointerup', 897, 500, { ctrlKey: true });

  expect(intents).toMatchObject([{ operations: [{ props: { x: 297, y: 100 } }] }]);
});

it.each([
  ['Ctrl', 'control', { ctrlKey: true }, 297],
  ['⌘ on a Mac', 'meta', { metaKey: true }, 297],
  ['Ctrl on a Mac', 'meta', { ctrlKey: true }, 300],
] as const)(
  'ZFL-07 AK2: with %s held from the start should save the left edge as the system expects',
  (...[, addKey, keys, x]) => {
    const { intents, settings, send } = setUp(other);
    settings.addKey = addKey;

    send('pointerdown', 600, 400, keys);
    send('pointermove', 897, 500, keys);
    send('pointerup', 897, 500, keys);

    expect(intents).toMatchObject([{ operations: [{ object: 'a', props: { x, y: 100 } }] }]);
  },
);

it('OBJ-14 AK9: with Alt held should ask for copies and move nothing', () => {
  const { intents, scene, send } = setUp();

  send('pointerdown', 600, 400);
  send('pointermove', 850, 400, { altKey: true });
  send('pointerup', 850, 400, { altKey: true });

  expect(intents).toEqual([{ type: 'duplicate', objects: ['a'], by: { x: 250, y: 0 } }]);
  expect(scene.get('a')?.rect.x).toBe(0);
});

it('OBJ-14 AK9: with Alt held and the pointer back where it began should ask for no copy', () => {
  const { intents, send } = setUp();

  send('pointerdown', 600, 400);
  send('pointermove', 850, 400, { altKey: true });
  send('pointermove', 600, 400, { altKey: true });
  send('pointerup', 600, 400, { altKey: true });

  expect(intents).toEqual([]);
});

it('PER-05 AK2: with a grid should save exactly the line, also when the view is enlarged', () => {
  const { intents, settings, viewport, send } = setUp();
  Object.assign(settings, { grid: { size: 25 } });
  viewport.camera.zoom(1.5, { x: 500, y: 300 });

  send('pointerdown', 600, 400);
  send('pointermove', 680, 400);
  send('pointerup', 680, 400);

  expect(intents).toMatchObject([{ operations: [{ object: 'a', props: { x: 50, y: 0 } }] }]);
});

it('OBJ-14 AK9, AK2: with a tool waiting should show where a click would put the object', () => {
  const { interaction, intents, send } = setUp(other);
  interaction.setTool('note', false);

  send('pointermove', 903, 450);
  const shown = interaction.waiting?.at;
  send('pointerdown', 903, 450);
  send('pointerup', 903, 450);

  expect(shown?.x).toBe(400);
  expect(intents[0]).toMatchObject({ operations: [{ op: 'create', props: { x: 300 } }] });
});

it.each([
  ['Shift', { shiftKey: true }, 'control'],
  ['Ctrl', { ctrlKey: true }, 'control'],
  ['Cmd', { metaKey: true }, 'meta'],
] as const)(
  'ZFL-04 AK2: with %s held should add what the marquee touches to the selection',
  (...[, keys, addKey]) => {
    const { selection, settings, send } = setUp(testObject('b', 'note', { x: 300 }));
    settings.addKey = addKey;
    selection.set(['b'], 'pointer');

    // Around the lower left corner of the first note.
    send('pointerdown', 450, 550, keys);
    send('pointermove', 550, 450, keys);
    send('pointerup', 550, 450, keys);

    expect(selection.ids).toEqual(['b', 'a']);
  },
);

it('ZFL-04 AK1: with a marquee should take frames only if they lie completely in it', () => {
  const frame = testObject('f', 'frame', { x: -400, y: -250, width: 200, height: 200 });
  const { selection, send } = setUp(frame);

  const selections = [250, 320].map((to) => {
    send('pointerdown', 20, 20);
    send('pointermove', to, 300);
    send('pointerup', to, 300);
    return selection.ids;
  });

  expect(selections).toEqual([[], ['f']]);
});

it('ZFL-06 AK2: with note and shape selected should save both scaled in one step', () => {
  const shape = testObject('s', 'shape', { x: 200, y: 200, width: 200, height: 100 });
  const { selection, intents, send } = setUp(shape);
  selection.set(['a', 's'], 'pointer');

  // Both reach from 0, 0 to 400, 300. The grip lies 8 pixels outside of the corner.
  send('pointerdown', 508 + 400, 308 + 300, { ctrlKey: true });
  send('pointermove', 508 + 200, 308 + 150, { ctrlKey: true });
  send('pointerup', 508 + 200, 308 + 150, { ctrlKey: true });

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [
        { object: 'a', props: { scale: 0.5 } },
        { object: 's', props: { x: 100, y: 100, width: 100, height: 50 } },
      ],
      select: ['a', 's'],
    },
  ]);
});

it('ZFL-09 AK1: with only one of two objects unlocked should not offer to scale', () => {
  const { interaction, selection } = setUp(testObject('l', 'note', { x: 300, locked: true }));

  selection.set(['a', 'l'], 'pointer');

  expect(interaction.scalable).toBeNull();
});

it('NOT-03 AK2: with the height of a neighbour close should take on the same', () => {
  const neighbour = testObject('b', 'note', { x: -480, y: -280, scale: 1.2 });
  const { selection, intents, send } = setUp(neighbour);
  selection.set(['a'], 'pointer');

  // From a height of 200 to 237, which is close to the 240 of the neighbour.
  send('pointerdown', 700, 500);
  send('pointermove', 737, 537);
  send('pointerup', 737, 537);

  expect(intents).toMatchObject([{ operations: [{ object: 'a', props: { scale: 1.2 } }] }]);
});

it('OBJ-14 AK8: with a frame around the selection should hold it and open the title', () => {
  const { interaction, selection, intents } = setUp();
  selection.set(['a'], 'keyboard');

  interaction.run({ type: 'frame_selection' });

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [
        { op: 'create', object: 'new-1', props: { x: -40, y: -40, width: 280, height: 280 } },
        { op: 'set', object: 'a', props: { parent: 'new-1' } },
      ],
      select: ['new-1'],
    },
    { type: 'write', object: { id: 'new-1' } },
  ]);
});

it('ZFL-08 AK6: with "to the top" should lay the selection over everything', () => {
  const { interaction, selection, intents } = setUp(testObject('b', 'note', { order: 'V00005' }));
  selection.set(['a'], 'keyboard');

  interaction.run({ type: 'to_top' });

  const [commit] = intents;
  const order =
    commit?.type === 'commit' && commit.operations[0]?.op === 'set'
      ? commit.operations[0].props['order']
      : null;
  expect(String(order) > 'V00005').toBe(true);
});

it('ZFL-08 AK6: with "to the bottom" in a frame should lay the selection below its content only', () => {
  const inFrame = { parent: 'f' };
  const { interaction, selection, intents } = setUp(
    testObject('f', 'frame', { x: 300, width: 900, height: 900, order: 'V00001' }),
    testObject('b', 'note', { x: 300, order: 'V00002', ...inFrame }),
    testObject('c', 'note', { x: 900, order: 'V00003', ...inFrame }),
  );
  selection.set(['c'], 'keyboard');

  interaction.run({ type: 'to_bottom' });

  const operations = intents.flatMap((intent) =>
    intent.type === 'commit' ? intent.operations : [],
  );
  expect(operations).toMatchObject([{ op: 'set', object: 'c' }]);
  const [change] = operations;
  const order = change?.op === 'set' ? String(change.props['order']) : '';
  expect(order < 'V00002').toBe(true);
});

it('with no right to edit should change nothing', () => {
  const { interaction, selection, intents, settings } = setUp();
  settings.readOnly = true;
  selection.set(['a'], 'keyboard');

  interaction.run({ type: 'move_to', x: 500, y: 0 });
  interaction.run({ type: 'frame_selection' });

  expect(intents).toEqual([]);
});
