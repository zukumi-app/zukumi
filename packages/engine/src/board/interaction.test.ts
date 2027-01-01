import { expect, it } from 'vitest';
import { shapeVariants } from '@zukumi/model';
import { testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';
import { finger, objects } from './test-support/interaction.ts';

it.each([
  { name: 'the middle button', event: { button: 1 } },
  { name: 'the right button', event: { button: 2 } },
  { name: 'one finger', event: finger(1) },
])('ZFL-01 AK3: with $name dragged should move the view along', ({ event }) => {
  const { viewport, send } = setUp();

  send('pointerdown', 550, 350, event);
  send('pointermove', 580, 330, event);
  send('pointermove', 600, 320, event);

  expect(viewport.camera.view.center).toEqual({ x: -50, y: 30 });
});

it('ZFL-01 AK3: with the space bar held should move the view instead of the object', () => {
  const { interaction, viewport, intents, send } = setUp();
  interaction.run({ type: 'hold_hand', on: true });

  send('pointerdown', 550, 350);
  send('pointermove', 600, 350);
  send('pointerup', 600, 350);

  expect(viewport.camera.view.center).toEqual({ x: -50, y: 0 });
  expect(intents).toEqual([]);
});

it('ZFL-01 AK3: with two fingers spread should zoom around their middle', () => {
  const { viewport, send } = setUp();

  send('pointerdown', 400, 300, finger(1));
  send('pointerdown', 600, 300, finger(2));
  send('pointermove', 300, 300, finger(1));
  send('pointermove', 700, 300, finger(2));

  const { center, zoom } = viewport.camera.view;
  expect(zoom).toBeCloseTo(2, 9);
  expect(center.x).toBeCloseTo(0, 9);
});

it('ZFL-01 AK3: with a finger resting should open the menu', () => {
  const { interaction, intents, send } = setUp();

  send('pointerdown', 550, 350, finger(1));
  interaction.wait(performance.now() + 600);

  expect(intents).toEqual([{ type: 'menu', at: { x: 550, y: 350 }, objects: ['a'] }]);
});

it('ZUS-12 AK1: with a finger drawing with the laser pointer should name its place and change nothing', () => {
  const { interaction, intents, pointed, send } = setUp();
  interaction.setTool('laser', false);

  send('pointerdown', 550, 350, finger(1));
  const pressed = [interaction.hoverPoint, interaction.gesture];
  send('pointermove', 600, 350, finger(1));
  send('pointerup', 600, 350, finger(1));

  expect(pressed).toEqual([{ x: 550, y: 350 }, 'laser']);
  expect(pointed.at(0)).toEqual({ x: 50, y: 50 });
  expect(pointed.at(-1)).toEqual({ x: 100, y: 50 });
  expect([interaction.tool, interaction.gesture]).toEqual(['laser', 'none']);
  expect(intents).toEqual([]);
});

it('ZFL-01 AK3: with a pen in use should select with it and move the view with a finger', () => {
  const { viewport, selection, send } = setUp();
  const pen = { pointerType: 'pen', pointerId: 5 } as const;

  send('pointerdown', 550, 350, pen);
  send('pointerup', 550, 350, pen);
  send('pointerdown', 550, 350, finger(1));
  send('pointermove', 600, 350, finger(1));

  expect(selection.ids).toEqual(['a']);
  expect(viewport.camera.view.center.x).toBe(-50);
});

it('ZFL-01 AK4: with a hand moving the view should not jump until it lets go', () => {
  const { viewport, send } = setUp();
  const farAway = { x: 9000, y: 9000, width: 200, height: 200 };
  send('pointerdown', 550, 350, { button: 1 });
  send('pointermove', 600, 350, { button: 1 });

  viewport.camera.reveal(farAway);
  const during = viewport.camera.view.center;
  send('pointerup', 600, 350, { button: 1 });
  viewport.camera.reveal(farAway);

  expect(during).toEqual({ x: -50, y: 0 });
  expect(viewport.camera.view.center.x).toBeGreaterThan(8000);
});

it.each(shapeVariants)(
  'OBJ-14 AK3: with a double click on a shape (%s) should open its text',
  (variant) => {
    const place = { x: 200, y: -200, width: 200, height: 160 };
    const { selection, intents, send } = setUp(testObject('s', 'shape', { ...place, variant }));

    // Its middle, on the screen.
    for (let press = 0; press < 2; press += 1) {
      send('pointerdown', 800, 180);
      send('pointerup', 800, 180);
    }

    expect(selection.ids).toEqual(['s']);
    expect(intents).toMatchObject([
      { type: 'write', object: { id: 's', kind: 'shape' }, field: 'text', draft: false },
    ]);
  },
);

it('OBJ-11 AK4: with an arrow on a topic should select the next one and move nothing', () => {
  const { interaction, selection, intents } = setUp(
    testObject('root', 'mindmap_node', { x: 300, y: 0 }, 'Root'),
    testObject('topic', 'mindmap_node', { branch: 'root', order: 'V1' }, 'Topic'),
  );
  selection.set(['topic'], 'pointer');

  interaction.run({ type: 'nudge', dx: -10, dy: 0 });

  expect([selection.ids, selection.shownFocus]).toEqual([['root'], 'root']);
  expect(intents).toEqual([]);
});

it('OBJ-11 AK4: with an arrow on the first topic should move the mind map', () => {
  const { interaction, selection, intents } = setUp(
    testObject('root', 'mindmap_node', { x: 300, y: 0 }, 'Root'),
    testObject('topic', 'mindmap_node', { branch: 'root', order: 'V1' }, 'Topic'),
  );
  selection.set(['root'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(selection.ids).toEqual(['root']);
  expect(intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'root', props: { x: 310 } }, {}] },
  ]);
});

it('ZFL-09 AK1: with a locked object should neither move nor delete it', () => {
  const locked = testObject('l', 'note', { x: 400, locked: true });
  const { interaction, selection, intents } = setUp(locked);
  selection.set(['l'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });
  interaction.run({ type: 'delete' });

  expect(intents).toEqual([]);
});

it.each([
  ['mouse', 12, 'scale'],
  ['mouse', 13, 'none'],
  ['pen', 12, 'scale'],
  ['pen', 13, 'none'],
  ['touch', 22, 'scale'],
  ['touch', 23, 'none'],
])('BAR-07 AK1: with a %s pressed %i pixels beside a handle should begin to: %s', (...given) => {
  const [pointerType, beside, gesture] = given;
  const { interaction, selection, send } = setUp();
  selection.set(['a'], 'pointer');
  // The lower right corner of the note.
  const at = [700 + beside, 500 + beside] as const;

  send('pointerdown', ...at, { pointerType });
  send('pointermove', at[0] + 15, at[1] + 15, { pointerType });

  expect(interaction.gesture === 'scale' ? 'scale' : 'none').toBe(gesture);
});

it.each([
  ['mouse', 12, 1],
  ['mouse', 13, 0],
  ['touch', 22, 1],
  ['touch', 23, 0],
])('BAR-07 AK1: with a %s click %i pixels beside a connection point should add %i', (...given) => {
  const [pointerType, beside, added] = given;
  const { selection, intents, send } = setUp();
  selection.set(['a'], 'pointer');
  // The point lies 20 pixels to the right of the note.
  const at = [720 + beside, 400] as const;

  send('pointerdown', ...at, { pointerType });
  send('pointerup', ...at, { pointerType });

  expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(added);
});

it.each(['note', 'pad'] as const)(
  'NOT-03 AK4, NOT-09 AK5: with the left side of a %s dragged should save the format in one change',
  (kind) => {
    const { selection, intents, send } = setUp(testObject('o', kind, { x: -300, y: 0 }));
    selection.set(['o'], 'pointer');

    send('pointerdown', 200, 400);
    send('pointermove', 180, 400);
    send('pointermove', 120, 400);
    send('pointerup', 120, 400);

    expect(intents.filter(({ type }) => type === 'commit')).toEqual([
      expect.objectContaining({
        operations: [{ op: 'set', object: 'o', props: { x: -440, format: 'wide' } }],
      }),
    ]);
  },
);

it('NOT-03 AK4: with a finger on the right side of a note should pull it wide and connect nothing', () => {
  const { selection, intents, send } = setUp();
  selection.set(['a'], 'pointer');

  send('pointerdown', 700, 400, finger(1));
  send('pointermove', 730, 400, finger(1));
  send('pointermove', 780, 400, finger(1));
  send('pointerup', 780, 400, finger(1));

  expect(intents.filter(({ type }) => type === 'commit')).toEqual([
    expect.objectContaining({
      operations: [{ op: 'set', object: 'a', props: { format: 'wide' } }],
    }),
  ]);
});

it.each(['mouse', 'pen', 'touch'])(
  'OBJ-04 AK9, NOT-03 AK4: with a %s right on the connection point of a note should add one, not take the side beside it',
  (pointerType) => {
    const { selection, intents, send } = setUp();
    selection.set(['a'], 'pointer');

    send('pointerdown', 720, 400, { pointerType });
    send('pointerup', 720, 400, { pointerType });

    expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(1);
  },
);

it('OBJ-04 AK9: with a finger right on the connection point of a shape should add one as well', () => {
  const { selection, intents, send } = setUp(testObject('s', 'shape', { x: -300, y: 0 }));
  selection.set(['s'], 'pointer');

  send('pointerdown', 460, 380, finger(1));
  send('pointerup', 460, 380, finger(1));

  expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(1);
});

it('ZFL-09 AK2: with a protected object should neither move, resize nor delete it', () => {
  const { interaction, selection, intents } = setUp(
    testObject('p', 'note', { x: 400, protected: true }),
  );
  selection.set(['p'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });
  interaction.run({ type: 'delete' });

  expect([intents, interaction.resizable]).toEqual([[], null]);
});

it('ZFL-09 AK2: with keys, numbers or alignment should stay where it is', () => {
  const { interaction, selection, intents } = setUp(...objects());
  selection.set(['f'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });
  interaction.run({ type: 'move_to', x: 0, y: 0 });
  interaction.run({ type: 'delete' });
  selection.set(['a', 'f'], 'keyboard');
  interaction.run({ type: 'align', to: 'left' });

  expect(intents).toEqual([]);
});

it.each([
  [false, 0],
  [true, 1],
])(
  'ZFL-09 AK2: with a drag and the right to protect %s should be moved %i times',
  (mayProtect, count) => {
    const { intents, scene, send } = setUp(...objects());
    scene.setMayProtect(mayProtect);

    send('pointerdown', 900, 400);
    send('pointermove', 940, 440);
    send('pointerup', 940, 440);

    expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(count);
  },
);

it('ZFL-09 AK2: with its size alone changed should still be saved', () => {
  const { interaction, selection, intents } = setUp(...objects());
  selection.set(['f'], 'keyboard');

  interaction.run({ type: 'resize', width: 500 });

  expect(intents).toHaveLength(1);
});

it('ZFL-09 AK2: with the right to protect should move together with what it holds', () => {
  const { interaction, selection, intents, scene } = setUp(...objects());
  scene.setMayProtect(true);
  selection.set(['f'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(intents).toHaveLength(1);
});

it('ZFL-09 AK2: with the right to protect should move protected objects like any other', () => {
  const { interaction, selection, intents, scene } = setUp(
    testObject('p', 'note', { x: 400, protected: true }),
  );
  scene.setMayProtect(true);
  selection.set(['p'], 'keyboard');

  interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(intents).toHaveLength(1);
});
