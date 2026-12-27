import { describe, expect, it } from 'vitest';
import { shapeVariants } from '@zukumi/model';
import { testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';

const finger = (pointerId: number) => ({ pointerType: 'touch', pointerId }) as const;

describe('moving the view', () => {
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
});

describe('changing objects', () => {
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
  ])(
    'BAR-07 AK1: with a %s click %i pixels beside a connection point should add %i',
    (...given) => {
      const [pointerType, beside, added] = given;
      const { selection, intents, send } = setUp();
      selection.set(['a'], 'pointer');
      // The point lies 20 pixels to the right of the note.
      const at = [720 + beside, 400] as const;

      send('pointerdown', ...at, { pointerType });
      send('pointerup', ...at, { pointerType });

      expect(intents.filter(({ type }) => type === 'commit')).toHaveLength(added);
    },
  );

  it('ZFL-09 AK2: with a protected object should neither move, resize nor delete it', () => {
    const { interaction, selection, intents } = setUp(
      testObject('p', 'note', { x: 400, protected: true }),
    );
    selection.set(['p'], 'keyboard');

    interaction.run({ type: 'nudge', dx: 10, dy: 0 });
    interaction.run({ type: 'delete' });

    expect([intents, interaction.resizable]).toEqual([[], null]);
  });

  describe('a frame that holds something protected', () => {
    const objects = () => [
      testObject('f', 'frame', { x: 400, y: 0, width: 300, height: 300 }),
      testObject('p', 'note', { x: 420, y: 20, parent: 'f', protected: true }),
    ];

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

  it('OBJ-04 AK7: with a connected object deleted should leave the connector with a free end', () => {
    const [start, end] = ['a', 'b'].map((object) => ({ object, anchor: null, x: 0, y: 0 }));
    const { interaction, selection, intents } = setUp(
      testObject('b', 'note', { x: 400 }),
      testObject('c', 'connector', { start, end } as object),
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
});

describe('dragging next to other objects', () => {
  // The note reaches from 500, 300 to 700, 500 on the screen, which is 0, 0 to 200, 200.
  const other = testObject('b', 'note', { x: 300, y: -250 });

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
    (_, addKey, keys, x) => {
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
    (_, keys, addKey) => {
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
});

describe('scaling', () => {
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
});

describe('commands for the selection', () => {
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
        ? commit.operations[0].props.order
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
    const order = change?.op === 'set' ? String(change.props.order) : '';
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
});

describe('connecting', () => {
  /** The note reaches from 500, 300 to 700, 500 on the screen. Its right point is 20 pixels away. */
  const rightPoint = [720, 400] as const;
  const other = testObject('b', 'note', { x: 300 });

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
    const { interaction, intents, send } = setUp(other);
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
    const { selection, intents, send } = setUp(other);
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
    const { interaction, scene, intents, send } = setUp(other);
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
  ])('OBJ-04 AK3: with %s should save the connector as the preview has shown it', (_, between) => {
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
  });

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
    const { intents, send } = setUp(other);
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
    (_, x, y) => {
      const [start, end] = [
        { object: 'a', anchor: null, x: 100, y: 100 },
        { object: null, anchor: null, x: 100, y: -200 },
      ];
      const line = { ...connectorLook, route: 'straight', start, end } as object;
      const { scene, selection, send } = setUp(testObject('c', 'connector', line));
      selection.set(['c'], 'pointer');

      send('pointerdown', 600, 100);
      send('pointermove', x, y, { shiftKey: true });

      const way = scene.get('c')?.way ?? [];
      const [from, to] = [way[0], way.at(-1)].map((command) => command?.slice(-2) as number[]);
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
    const { interaction, selection, intents } = setUp(other);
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
    const { interaction, intents, send } = setUp(other);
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
    const { interaction, selection, intents } = setUp(other);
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

  it('OBJ-04 AK2: with an end dragged to another object should save only this end', () => {
    const [start, end] = [
      { object: 'a', anchor: null, x: 200, y: 100 },
      { object: null, anchor: null, x: 100, y: -200 },
    ];
    const line = { ...connectorLook, route: 'straight', start, end } as object;
    const { selection, intents, send } = setUp(other, testObject('c', 'connector', line));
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

  describe('bending', () => {
    /** Runs level through 200, 100 on the screen if it is not bent. */
    function setUpBent(bend: number) {
      const [start, end] = [-400, -200].map((x) => ({ object: null, anchor: null, x, y: -200 }));
      const line = { ...connectorLook, route: 'curved', bend, start, end } as object;
      const board = setUp(testObject('c', 'connector', line));
      board.selection.set(['c'], 'pointer');
      return board;
    }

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

      for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup']) {
        send(type, 200, 140);
      }

      expect(intents).toMatchObject([
        { type: 'commit', operations: [{ op: 'set', object: 'c', props: { bend: 0 } }] },
      ]);
    });
  });

  it('ZFL-08 AK2, OBJ-14 AK8: with two objects grouped should save one group for both', () => {
    const { interaction, selection, intents } = setUp(other);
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
});

describe('commenting', () => {
  /** The note reaches from 500, 300 to 700, 500 on the screen. */
  function setUpTool({ keep = false, readOnly = false } = {}) {
    const board = setUp();
    board.settings.readOnly = readOnly;
    board.interaction.setTool('comment', keep);
    return board;
  }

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
});

describe('drawing', () => {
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
});
