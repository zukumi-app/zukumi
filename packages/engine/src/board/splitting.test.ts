import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';

const line = (props: object = {}) =>
  testObject('c', 'connector', {
    ...connectorLook,
    route: 'straight',
    color: 'plum',
    start: { object: 'a', anchor: null, x: 200, y: 100 },
    end: { object: 'b', anchor: { x: 0, y: 0.5 }, x: 600, y: 100 },
    order: 'b00000',
    ...props,
  } as object);
const loose = testObject('n', 'note', { x: 0, y: -300, order: 'c00000' });

/** Notes at 0 and 600 with a line between them, and a loose one above, all 200 wide and high. */
function withLine(props: object = {}, ...others: ReturnType<typeof testObject>[]) {
  const board = setUp(testObject('b', 'note', { x: 600 }), line(props), loose, ...others);
  const drag = (x: number, y: number, keys: Partial<PointerEvent> = {}): void => {
    board.send('pointerdown', 600, 100);
    board.send('pointermove', 650, 150, keys);
    board.send('pointermove', x, y, keys);
  };
  return { ...board, drag };
}
/** Where the middle of the line is on the screen. */
const onLine = [900, 400] as const;

describe('laying something down on a connector', () => {
  it('OBJ-04 AK15: with a note let go on a connector should put it in between, in one step', () => {
    const { intents, drag, send } = withLine();
    drag(...onLine);

    send('pointerup', ...onLine);

    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [
          { op: 'set', object: 'n', props: { x: 300, y: 0 } },
          { op: 'set', object: 'c', props: { end: { object: 'n', anchor: null }, bend: 0 } },
          {
            op: 'create',
            kind: 'connector',
            props: {
              start: { object: 'n', anchor: null },
              end: { object: 'b', anchor: { x: 0, y: 0.5 } },
              color: 'plum',
              route: 'straight',
              endTip: 'arrow',
            },
          },
        ],
        select: ['n'],
      },
    ]);
  });

  it('OBJ-04 AK15: with a label and tips of its own should keep the label on the first part and the tips on both', () => {
    const labelled = testObject(
      'c',
      'connector',
      { ...line().props, startTip: 'dot', endTip: 'triangle' } as object,
      'then',
    );
    const board = setUp(testObject('b', 'note', { x: 600 }), labelled, loose);
    board.send('pointerdown', 600, 100);
    board.send('pointermove', 650, 150);
    board.send('pointermove', ...onLine);

    board.send('pointerup', ...onLine);

    const operations = board.intents.flatMap((intent) =>
      intent.type === 'commit' ? intent.operations : [],
    );
    const [first, second] = [
      operations.find((each) => each.op === 'set' && each.object === 'c'),
      operations.find((each) => each.op === 'create'),
    ];
    expect(operations.map(({ op }) => op).toSorted()).toEqual(['create', 'set', 'set']);
    expect(first).toMatchObject({ props: { end: { object: 'n' } } });
    expect(first).not.toHaveProperty(['props', 'startTip']);
    expect(first).not.toHaveProperty(['props', 'endTip']);
    expect(second).toMatchObject({ props: { startTip: 'dot', endTip: 'triangle' } });
  });

  it('OBJ-04 AK15: with a note over a connector should say which one takes it', () => {
    const { interaction, drag } = withLine();

    drag(...onLine);

    expect(interaction.splitting).toBe('c');
  });

  it.each([
    ['Ctrl', 'control', { ctrlKey: true }],
    ['⌘', 'meta', { metaKey: true }],
  ] as const)('OBJ-04 AK15: with %s held should only move the note', (_key, addKey, keys) => {
    const { interaction, intents, settings, drag, send } = withLine();
    settings.addKey = addKey;
    drag(...onLine, keys);

    const { splitting } = interaction;
    send('pointerup', ...onLine, keys);

    expect(splitting).toBeNull();
    expect(intents).toMatchObject([{ operations: [{ op: 'set', object: 'n' }] }]);
    expect(intents[0]).toHaveProperty('operations.length', 1);
  });

  it.each([
    ['a locked connector', { locked: true }],
    ['a protected connector', { protected: true }],
  ])('OBJ-04 AK15: with %s should leave it whole', (_case, props) => {
    const { interaction, scene, drag } = withLine(props);
    scene.setMayProtect(true);

    drag(...onLine);

    expect(interaction.splitting).toBeNull();
  });

  it('OBJ-04 AK15: with a note that has a connector already should leave the other one whole', () => {
    const own = testObject('o', 'connector', {
      ...connectorLook,
      start: { object: 'n', anchor: null, x: 0, y: 0 },
      end: { object: null, anchor: null, x: 0, y: -600 },
    });
    const { interaction, drag } = withLine({}, own);

    drag(...onLine);

    expect(interaction.splitting).toBeNull();
  });

  it('OBJ-04 AK15: with the note beside the connector should leave it whole', () => {
    const { interaction, drag } = withLine();

    drag(900, 300);

    expect(interaction.splitting).toBeNull();
  });

  it('OBJ-04 AK15: with the drag cancelled should change nothing', () => {
    const { interaction, intents, drag } = withLine();
    drag(...onLine);

    interaction.abort();

    expect(interaction.splitting).toBeNull();
    expect(intents).toEqual([]);
  });

  it('OBJ-04 AK15: with a new note placed on a connector should put it in between', () => {
    const { interaction, intents, send } = withLine();
    interaction.setTool('note', false);

    send('pointerdown', ...onLine);
    send('pointerup', ...onLine);

    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [
          { op: 'create', object: 'new-1', kind: 'note' },
          { op: 'set', object: 'c', props: { end: { object: 'new-1' } } },
          { op: 'create', props: { start: { object: 'new-1' }, end: { object: 'b' } } },
        ],
        select: ['new-1'],
      },
      { type: 'write', object: { id: 'new-1' } },
    ]);
  });
});

describe('inserting a step', () => {
  it('OBJ-04 AK16: with room enough should put an object like the first one in the middle', () => {
    const { interaction, selection, intents } = withLine();
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [
          { op: 'create', object: 'new-1', kind: 'note', props: { x: 300, y: 0, color: 'straw' } },
          { op: 'set', object: 'c', props: { end: { object: 'new-1' } } },
          { op: 'create', props: { start: { object: 'new-1' }, end: { object: 'b' } } },
        ],
        select: ['new-1'],
      },
      { type: 'write', object: { id: 'new-1' } },
    ]);
  });

  it('OBJ-04 AK16: with too little room should move what lies behind it', () => {
    const near = testObject('b', 'note', { x: 280 });
    const { interaction, selection, intents } = setUp(near, line());
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    expect(intents[0]).toMatchObject({
      operations: [
        { op: 'set', object: 'b', props: { x: 560 } },
        { op: 'create', kind: 'note', props: { x: 280, y: 0 } },
        { op: 'set', object: 'c' },
        { op: 'create', kind: 'connector' },
      ],
    });
  });

  it('OBJ-04 AK16: with a connector that leads up should move what lies below', () => {
    const above = testObject('b', 'note', { y: -280 });
    const { interaction, selection, intents } = setUp(above, line());
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    expect(intents[0]).toMatchObject({
      operations: [
        { op: 'set', object: 'a', props: { y: 280 } },
        { op: 'create', kind: 'note', props: { x: 0, y: 0 } },
        { op: 'set', object: 'c', props: { end: { object: 'new-1' } } },
        { op: 'create', props: { end: { object: 'b' } } },
      ],
    });
  });

  it('OBJ-04 AK16: with a locked object behind it should leave that where it is', () => {
    const near = testObject('b', 'note', { x: 280, locked: true });
    const { interaction, selection, intents } = setUp(near, line());
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    expect(intents[0]).toMatchObject({
      operations: [{ op: 'create', props: { x: 140 } }, { object: 'c' }, { op: 'create' }],
    });
  });

  it('OBJ-04 AK16: with a free end should take it along to the new connector', () => {
    const free = { object: null, anchor: null, x: 240, y: 100 };
    const { interaction, selection, intents } = setUp(line({ end: free }));
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    const created = expect.objectContaining({ end: { ...free, x: 560 } }) as object;
    expect(intents[0]).toMatchObject({
      operations: expect.arrayContaining([
        expect.objectContaining({ op: 'create', kind: 'connector', props: created }),
      ]) as unknown[],
    });
  });

  it.each([
    ['a protected connector', { protected: true }, false],
    ['a locked connector', { locked: true }, false],
    ['no right to edit', {}, true],
  ])('OBJ-04 AK16: with %s should do nothing', (_case, props, readOnly) => {
    const { interaction, scene, selection, settings, intents } = withLine(props);
    scene.setMayProtect(true);
    settings.readOnly = readOnly;
    selection.set(['c'], 'keyboard');

    interaction.run({ type: 'insert_step' });

    expect(intents).toEqual([]);
  });
});
