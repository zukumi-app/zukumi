import { describe, expect, it, vi } from 'vitest';
import { testMeasure, testObject } from '../test-support.ts';
import { plainParagraph } from '../text/index.ts';
import { setUp } from './test-support.ts';

const noteTemplate = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'straw' },
} as const;

// The note reaches from 500, 300 to 700, 500 on the screen, which is 0, 0 to 200, 200.
describe('dragging a tool onto the board', () => {
  it('ZFL-10 AK1: with the pointer let go should create the object there and open it', () => {
    const { interaction, intents, send } = setUp();
    interaction.beginPlacing(noteTemplate, 1);

    send('pointermove', 200, 200);
    send('pointermove', 250, 200);
    send('pointerup', 250, 200);

    expect(intents).toMatchObject([
      { type: 'commit', operations: [{ op: 'create', kind: 'note', props: { x: -350, y: -200 } }] },
      { type: 'write' },
    ]);
  });

  it('ZFL-10 AK2: with the pointer on its way should show the object itself', () => {
    const { interaction, scene, intents, send } = setUp();
    interaction.beginPlacing(noteTemplate, 1);

    send('pointermove', 200, 200);

    expect(scene.get('new-1')?.object.kind).toBe('note');
    expect(intents).toEqual([]);
  });

  it('ZFL-10 AK3: with the drag cancelled should leave nothing behind', () => {
    const { interaction, scene, intents, send } = setUp();
    interaction.beginPlacing(noteTemplate, 1);
    send('pointermove', 200, 200);

    interaction.abort();

    expect(scene.get('new-1')).toBeUndefined();
    expect(intents).toEqual([]);
  });

  it('ZFL-10 AK3: with the pointer let go over a bar should create nothing', () => {
    const { interaction, viewport, intents, send } = setUp();
    viewport.setObstacles([{ x: 0, y: 500, width: 1000, height: 100 }]);
    interaction.beginPlacing(noteTemplate, 1);
    send('pointermove', 200, 200);

    send('pointerup', 200, 550);

    expect(intents).toEqual([]);
  });

  it('with no right to edit should not begin', () => {
    const { interaction, settings } = setUp();
    settings.readOnly = true;

    interaction.beginPlacing(noteTemplate, 1);

    expect(interaction.isActive).toBe(false);
  });
});

describe('the end of a press', () => {
  it('OBJ-14 AK3: with a click on an object should tell the page at once, not with the next picture', () => {
    const { selection, send, surroundings } = setUp();
    const heard: string[][] = [];
    Object.assign(surroundings, { settled: () => heard.push([...selection.ids]) });

    send('pointerdown', 550, 350);
    expect(heard).toEqual([]);
    send('pointerup', 550, 350);

    expect(heard).toEqual([['a']]);
  });

  it('ZFL-12 AK1: with an object selected by the page should tell it at once whose keys follow', () => {
    const { interaction, selection, surroundings } = setUp();
    selection.set(['a'], 'pointer');
    const heard: string[] = [];
    Object.assign(surroundings, { settled: () => heard.push(selection.by) });

    interaction.select(['a']);

    expect(heard).toEqual(['program']);
  });

  it('ZFL-12 AK1: with a tool chosen should tell the page at once, whose bar may be in the way', () => {
    const { interaction, surroundings } = setUp();
    const heard: string[] = [];
    Object.assign(surroundings, { settled: () => heard.push(interaction.tool) });

    interaction.setTool('shape', false);

    expect(heard).toEqual(['shape']);
  });

  it('ZFL-12 AK1: with the selection cancelled should tell the page at once', () => {
    const { interaction, selection, surroundings } = setUp();
    selection.set(['a'], 'pointer');
    const heard: string[][] = [];
    Object.assign(surroundings, { settled: () => heard.push([...selection.ids]) });

    interaction.run({ type: 'cancel' });

    expect(heard).toEqual([[]]);
  });
});

describe('creating with a tool', () => {
  it('OBJ-02 AK1: with free text should only show it until something is written', () => {
    const { interaction, intents, send, surroundings } = setUp();
    const setDraft = vi.fn();
    Object.assign(surroundings, { setDraft });
    interaction.setTool('text', false);

    send('pointerdown', 100, 100);
    send('pointerup', 100, 100);

    expect(setDraft).toHaveBeenCalledTimes(1);
    expect(setDraft.mock.calls[0]?.[0]).toMatchObject({ kind: 'text', props: { width: 104 } });
    expect(intents.filter(({ type }) => type === 'commit')).toEqual([]);
  });

  it('with a frame drawn should give it the size of the drag', () => {
    const { interaction, intents, send } = setUp();
    interaction.setTool('frame', false);

    send('pointerdown', 100, 100);
    send('pointermove', 200, 200);
    send('pointermove', 420, 400);
    send('pointerup', 420, 400);

    expect(intents[0]).toMatchObject({
      operations: [
        { op: 'create', kind: 'frame', props: { x: -400, y: -200, width: 320, height: 300 } },
      ],
    });
  });

  it('OBJ-14 AK9: with free text or a connector chosen should not line up anything', () => {
    const { interaction, send } = setUp();

    const shown = (['text', 'connector'] as const).map((tool) => {
      interaction.setTool(tool, false);
      send('pointermove', 497, 570);
      return interaction.waiting?.guides ?? null;
    });

    expect(shown).toEqual([null, []]);
  });
});

it('with a double click should open the text where it was clicked', () => {
  const { intents, send } = setUp();

  for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const)
    send(type, 550, 350);

  expect(intents).toMatchObject([
    { type: 'write', object: { id: 'a' }, caret: { x: 550, y: 350 } },
  ]);
});

it('with a double click on words that hide their signs should open the text at the same words', () => {
  const place = { x: 300, y: 0, sizing: 'fixed', width: 200, fontSize: 20 } as const;
  const party = testObject('b', 'text', { ...place, readAs: 'markdown' }, '**Party**');
  const { intents, scene, send } = setUp(party);
  const { runs, ...paragraph } = plainParagraph('Party');
  const words = { ...paragraph, runs: runs.map((run) => ({ ...run, written: 2 })) };
  const reading = { parts: [{ type: 'words', level: 0, paragraphs: [words] }] } as const;
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'en', personName: () => null, readingOf: () => reading });

  // Behind the second letter. All are 10 wide, and the sheet has an edge of 20.
  for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const)
    send(type, 841, 330);

  expect(intents).toMatchObject([
    { type: 'write', object: { id: 'b' }, caret: { paragraph: 0, at: 4 } },
  ]);
});

it('with someone writing and the board pressed should end the writing', () => {
  const { intents, send, surroundings } = setUp();
  Object.assign(surroundings, { writing: 'a' });

  send('pointerdown', 100, 100);

  expect(intents).toEqual([{ type: 'stop_writing' }]);
});

it('NOT-03 AK1: with a corner dragged should save the new scale once', () => {
  const { selection, intents, send } = setUp();
  selection.set(['a'], 'pointer');

  send('pointerdown', 700, 500);
  send('pointermove', 760, 560);
  send('pointermove', 800, 600);
  send('pointerup', 800, 600);

  expect(intents).toMatchObject([
    {
      type: 'commit',
      operations: [{ op: 'set', object: 'a', props: { scale: 1.5 } }],
      select: ['a'],
    },
  ]);
});

it('with resizing cancelled should show the old size and save nothing', () => {
  const { interaction, selection, scene, intents, send } = setUp();
  selection.set(['a'], 'pointer');
  send('pointerdown', 700, 500);
  send('pointermove', 800, 600);
  const during = scene.get('a')?.rect.width;

  interaction.abort();

  expect([during, scene.get('a')?.rect.width]).toEqual([300, 200]);
  expect(intents).toEqual([]);
});

it.each([
  { corner: 'lower right', x: 700, y: 500, cursor: 'nwse-resize' },
  { corner: 'upper right', x: 700, y: 300, cursor: 'nesw-resize' },
  { corner: 'upper left', x: 500, y: 300, cursor: 'nwse-resize' },
] as const)('ZFL-06: with the pointer on the $corner should show $cursor', ({ x, y, cursor }) => {
  const board = setUp();
  board.selection.set(['a'], 'pointer');

  board.send('pointermove', x, y);

  expect(board.cursor()).toBe(cursor);
});

it('ZFL-06: with a shape turned by a quarter should turn the cursor as well', () => {
  const shape = testObject('s', 'shape', {
    x: -400,
    y: -200,
    width: 200,
    height: 100,
    rotation: 90,
  });
  const { selection, scene, send, cursor } = setUp(shape);
  selection.set(['s'], 'pointer');
  const rect = scene.get('s')?.rect ?? { x: 0, y: 0, width: 0, height: 0 };

  // The lower right corner of the shape now lies at the lower left.
  send('pointermove', 500 + rect.x, 300 + rect.y + rect.height);

  expect(cursor()).toBe('nesw-resize');
});

it('with the pointer taken away by the browser should put the object back', () => {
  const { interaction, intents, send } = setUp();
  send('pointerdown', 600, 400);
  send('pointermove', 800, 500);

  send('pointercancel', 800, 500);

  expect(interaction.gesture).toBe('none');
  expect(interaction.hoverPoint).toBeNull();
  expect(intents).toEqual([]);
});

it('with the pointer gone from the canvas should forget what was below it', () => {
  const { interaction, send } = setUp();
  send('pointermove', 600, 400);
  const before = interaction.hovered;

  send('pointerleave', 1100, 400);

  expect([before, interaction.hovered]).toEqual(['a', null]);
});

it('NOT-07 AK1: with one object selected should also mean it without a pointer over it', () => {
  const { interaction, selection, send } = setUp(testObject('b', 'note', { x: 300 }));
  selection.set(['b'], 'pointer');
  const alone = interaction.pointedAt;
  send('pointermove', 600, 400);
  const withPointer = interaction.pointedAt;

  selection.set(['a', 'b'], 'pointer');

  expect([alone, withPointer, interaction.pointedAt]).toEqual([['b'], ['a', 'b'], ['a']]);
});

it('with the object below the pointer deleted should forget it', () => {
  const { interaction, scene, send } = setUp();
  send('pointermove', 600, 400);
  scene.load({ size: 0, get: () => undefined, ids: () => [] });

  interaction.forgetMissing();

  expect(interaction.hovered).toBeNull();
});

it('ZFL-01 AK3: with the wheel turned should move the view', () => {
  const { viewport, sendToHost } = setUp();

  const event = sendToHost('wheel', {
    deltaX: 0,
    deltaY: 50,
    deltaMode: 0,
    clientX: 0,
    clientY: 0,
  });

  expect(viewport.camera.view.center).toEqual({ x: 0, y: 50 });
  // Otherwise the page would scroll as well.
  expect(event.defaultPrevented).toBe(true);
});

it('ZFL-01 AK3: with two fingers spread on a trackpad in Safari should zoom', () => {
  const { viewport, sendToHost } = setUp();
  const middle = { clientX: 500, clientY: 300 };
  sendToHost('gesturestart', { scale: 1, ...middle });

  sendToHost('gesturechange', { scale: 1.2, ...middle });
  sendToHost('gesturechange', { scale: 1.32, ...middle });

  expect(viewport.camera.view.zoom).toBeCloseTo(1.32, 9);
});

it.each([
  {
    where: 'at the selection',
    bounds: { x: 10, y: 20, width: 100, height: 50 },
    at: { x: 10, y: 70 },
  },
  { where: 'in the middle without one', bounds: null, at: { x: 500, y: 300 } },
])('BAR-04 AK1: with the menu asked for by key should open it $where', ({ bounds, at }) => {
  const { intents, send, surroundings } = setUp();
  Object.assign(surroundings, { selectionBounds: bounds });

  send('contextmenu', 0, 0);

  expect(intents).toEqual([{ type: 'menu', at, objects: [] }]);
});

it.each([
  ['nothing selected', [], ['b']],
  ['another object selected', ['a'], ['a']],
])(
  'BAR-04 AK1: with the menu asked for by key and %s should refer to %s',
  (...[, selected, objects]) => {
    const { intents, send, selection } = setUp(testObject('b', 'note', { x: 300 }));
    selection.set(selected, 'keyboard');
    selection.follow('b');

    send('contextmenu', 0, 0);

    expect(intents).toMatchObject([{ type: 'menu', objects }]);
  },
);

it('with the menu asked for by a finger should wait for the resting finger instead', () => {
  const { intents, send } = setUp();

  send('contextmenu', 600, 400, { pointerType: 'touch' });

  expect(intents).toEqual([]);
});

describe('at the edge of the canvas', () => {
  it('ZFL-05 AK3: with an object held there should move the view and take the object along', () => {
    const { interaction, viewport, send } = setUp();
    send('pointerdown', 600, 400);
    send('pointermove', 1000, 400);
    const before = interaction.carriedBy.x;

    const goesOn = interaction.panAtEdge(100);

    expect(goesOn).toBe(true);
    // The pointer is at the very edge, where the view moves fastest.
    expect(viewport.camera.view.center.x).toBe(90);
    expect(interaction.carriedBy.x - before).toBe(90);
  });

  it.each([
    { edge: 'left', at: [0, 400], by: { x: -90, y: 0 } },
    { edge: 'right', at: [1000, 400], by: { x: 90, y: 0 } },
    { edge: 'upper', at: [600, 0], by: { x: 0, y: -90 } },
    { edge: 'lower', at: [600, 600], by: { x: 0, y: 90 } },
  ] as const)(
    'ZFL-05 AK3: with an object held at the $edge edge should move the view that way',
    (given) => {
      const { interaction, viewport, send } = setUp();
      send('pointerdown', 600, 400);
      send('pointermove', given.at[0], given.at[1]);

      interaction.panAtEdge(100);

      expect(viewport.camera.view.center).toEqual(given.by);
    },
  );

  it.each([
    { name: 'the pointer in the middle', x: 700, isPressed: true },
    { name: 'nothing being dragged', x: 1000, isPressed: false },
  ])('ZFL-05 AK3: with $name should stand still', ({ x, isPressed }) => {
    const { interaction, viewport, send } = setUp();
    if (isPressed) send('pointerdown', 600, 400);
    send('pointermove', x, 400);

    const goesOn = interaction.panAtEdge(100);

    expect(goesOn).toBe(false);
    expect(viewport.camera.view.center).toEqual({ x: 0, y: 0 });
  });
});

it('ZFL-04 AK1: with a marquee should select a connector only where its line runs', () => {
  // From the upper left to the lower right, so that the other corners of its frame are empty.
  const [start, end] = [
    { object: null, anchor: null, x: -400, y: -200 },
    { object: null, anchor: null, x: -200, y: 0 },
  ];
  const { selection, send } = setUp(
    testObject('c', 'connector', { route: 'straight', start, end }),
  );

  const selections = [230, 280].map((to) => {
    send('pointerdown', 320, 90);
    send('pointermove', 260, to);
    send('pointerup', 260, to);
    return selection.ids;
  });

  expect(selections).toEqual([[], ['c']]);
});
