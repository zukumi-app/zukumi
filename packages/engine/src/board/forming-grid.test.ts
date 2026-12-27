import type { BoardObject, Id, Operation } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { GridSession } from '../contract.ts';
import { testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

const note = (id: Id, x: number, y: number, props: object = {}): BoardObject =>
  testObject(id, 'note', { x, y, ...props });

/** Together with the note "a" at 0, 0 two untidy rows of notes that are 200 wide and high. */
const untidy = [note('b', 230, 10), note('c', 5, 240), note('d', 260, 250)];

type Board = ReturnType<typeof setUp>;

function select(others: readonly BoardObject[], ids: readonly Id[]): Board {
  const board = setUp(...others);
  board.selection.set(ids, 'pointer');
  return board;
}

function begin({ interaction }: Board): GridSession {
  const session = interaction.formGrid();
  if (session === null) throw new Error('There is no grid');
  return session;
}

const saved = ({ intents }: Board): Operation[] =>
  intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
const placesOf = ({ scene }: Board, ...ids: Id[]): (readonly [number, number] | undefined)[] =>
  ids.map((id) => {
    const rect = scene.get(id)?.rect;
    return rect && [rect.x, rect.y];
  });

describe('forming a grid', () => {
  it('ZFL-08 AK7: with two untidy rows should show two columns at once and save nothing', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);

    const session = begin(board);

    expect(session.columns).toBe(2);
    expect(placesOf(board, 'a', 'b', 'c', 'd')).toEqual([
      [0, 0],
      [220, 0],
      [0, 220],
      [220, 220],
    ]);
    expect(board.interaction.gesture).toBe('grid');
    expect(saved(board)).toEqual([]);
  });

  it('ZFL-08 AK7: with the grid finished should save it in one step and keep the selection', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);

    begin(board).finish();

    expect(board.intents).toEqual([
      {
        type: 'commit',
        select: ['a', 'b', 'c', 'd'],
        operations: [
          { op: 'set', object: 'b', props: { x: 220, y: 0 } },
          { op: 'set', object: 'c', props: { x: 0, y: 220 } },
          { op: 'set', object: 'd', props: { x: 220, y: 220 } },
        ],
      },
    ]);
    expect(board.interaction.gesture).toBe('none');
  });

  it.each([
    [400, 4],
    [150, 3],
    [-300, 1],
  ])('ZFL-08 AK7: with a pull of %d should form %d columns', (by, columns) => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    const session = begin(board);

    session.widen(by);

    expect(session.columns).toBe(columns);
  });

  it('ZFL-08 AK7: with the view closer should follow the pointer, not the board', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    board.viewport.camera.zoom(2, { x: 0, y: 0 });
    const session = begin(board);

    session.widen(300);

    expect(session.columns).toBe(3);
  });

  it('ZFL-08 AK7: with several pulls should always begin at the first places', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    const session = begin(board);
    session.widen(400);
    session.widen(-300);

    session.finish();

    expect(saved(board)).toEqual([
      { op: 'set', object: 'b', props: { x: 0, y: 220 } },
      { op: 'set', object: 'c', props: { x: 0, y: 440 } },
      { op: 'set', object: 'd', props: { x: 0, y: 660 } },
    ]);
  });

  it('ZFL-08 AK7: with steps beyond a single row should stay there', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    const session = begin(board);

    for (const _ of [1, 2, 3, 4]) session.step(1);

    expect(session.columns).toBe(4);
  });

  it('ZFL-08 AK7: with different sizes and turned objects should keep size and angle', () => {
    const shape = testObject('s', 'shape', { x: 300, y: 80, width: 80, height: 40, rotation: 90 });
    const board = select([shape], ['a', 's']);

    begin(board).finish();

    // Upright it is 40 wide and 80 high, around the same middle.
    expect(saved(board)).toEqual([{ op: 'set', object: 's', props: { x: 200, y: 20 } }]);
  });
});

describe('giving a grid up', () => {
  it.each<[string, (board: Board, session: GridSession) => void]>([
    [
      'the grid given up',
      (_, session) => {
        session.cancel();
      },
    ],
    ['Escape', ({ interaction }) => interaction.run({ type: 'cancel' })],
    [
      'a press on the canvas',
      ({ send }) => {
        send('pointerdown', 20, 20);
      },
    ],
    [
      'another tool',
      ({ interaction }) => {
        interaction.setTool('note', false);
      },
    ],
  ])('ZFL-08 AK7: with %s should show everything where it was', (_, act) => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    const session = begin(board);

    act(board, session);
    session.finish();

    expect(placesOf(board, 'b', 'c', 'd')).toEqual([
      [230, 10],
      [5, 240],
      [260, 250],
    ]);
    expect(saved(board)).toEqual([]);
  });

  it('with an object deleted by somebody else should give the grid up', () => {
    const board = select(untidy, ['a', 'b', 'c', 'd']);
    const session = begin(board);
    board.document.remove('c');
    board.scene.refresh(new Set(['c']));

    board.interaction.forgetMissing();
    session.finish();

    expect(board.interaction.gesture).toBe('none');
    expect(saved(board)).toEqual([]);
  });
});

describe('what a grid is made of', () => {
  const connector = testObject('line', 'connector', {
    start: { object: 'a', anchor: { x: 1, y: 0.5 }, x: 200, y: 100 },
    end: { object: 'b', anchor: { x: 0, y: 0.5 }, x: 300, y: 100 },
  });

  it.each<[string, BoardObject[], Id[]]>([
    ['a single object', [], ['a']],
    ['an object and a connector', [note('b', 300, 0), connector], ['a', 'line']],
    ['a locked object beside a free one', [note('b', 300, 0, { locked: true })], ['a', 'b']],
    ['a protected object beside a free one', [note('b', 300, 0, { protected: true })], ['a', 'b']],
    [
      'a frame and its content',
      [
        testObject('f', 'frame', { x: 300, width: 500, height: 500 }),
        note('n', 310, 10, { parent: 'f' }),
      ],
      ['f', 'n'],
    ],
    [
      'two notes in a stack',
      [
        testObject('s', 'stack', { x: 300, fan: 'open' }),
        note('n', 300, 0, { parent: 's', rank: 'V1' }),
        note('m', 300, 0, { parent: 's', rank: 'V2' }),
      ],
      ['n', 'm'],
    ],
  ])('ZFL-08 AK7: with %s should offer no grid', (_, others, ids) => {
    const board = select(others, ids);

    const session = board.interaction.formGrid();

    expect(session).toBeNull();
    expect(board.interaction.canFormGrid).toBe(false);
  });

  it('ZFL-08 AK7: with no right to edit should offer no grid', () => {
    const board = select(untidy, ['a', 'b', 'c']);
    board.settings.readOnly = true;

    expect(board.interaction.canFormGrid).toBe(false);
  });

  it('ZFL-08 AK7: with something locked among others should leave it where it is', () => {
    const board = select([...untidy, note('l', 700, 90, { locked: true })], ['a', 'b', 'c', 'l']);

    begin(board).finish();

    expect(saved(board).map(({ object }) => object)).toEqual(['b', 'c']);
  });

  it('ZFL-08 AK7: with something protected among others should leave it where it is', () => {
    const fixed = note('p', 700, 90, { protected: true });
    const board = select([...untidy, fixed], ['a', 'b', 'c', 'p']);

    begin(board).finish();

    expect(saved(board).map(({ object }) => object)).toEqual(['b', 'c']);
  });

  it('ZFL-08 AK7: with an open stack should move it with all of its notes', () => {
    const others = [
      testObject('s', 'stack', { x: 300, y: 50, fan: 'open' }),
      note('n', 300, 50, { parent: 's', rank: 'V1' }),
      note('m', 300, 50, { parent: 's', rank: 'V2' }),
    ];
    const board = select(others, ['a', 's']);
    const before = placesOf(board, 's', 'n', 'm');

    begin(board);

    const after = placesOf(board, 's', 'n', 'm');
    const moves = after.map((place, index) => [
      (place?.[0] ?? 0) - (before[index]?.[0] ?? 0),
      (place?.[1] ?? 0) - (before[index]?.[1] ?? 0),
    ]);
    expect(moves[0]).not.toEqual([0, 0]);
    expect(moves).toEqual(Array(3).fill(moves[0]));
  });

  it('ZFL-08 AK7: with a connector should keep it at the objects it joins', () => {
    const ends = {
      start: { object: 'a', anchor: null, x: 0, y: 0 },
      end: { object: 'b', anchor: null, x: 0, y: 0 },
    };
    const line = testObject('line', 'connector', { route: 'straight', ...ends });
    const board = select([note('b', 400, 90), line], ['a', 'b', 'line']);

    begin(board);
    board.scene.route(Infinity);

    const way = board.scene.get('line')?.way ?? [];
    expect([way[0]?.slice(-2), way.at(-1)?.slice(-2)]).toEqual([
      [200, 100],
      [220, 100],
    ]);
    expect(saved(board)).toEqual([]);
  });

  it('ZFL-08 AK7: with a group should move it as one', () => {
    const group = { groups: ['g'] };
    const others = [note('b', 300, 30, group), note('c', 520, 60, group)];
    const board = select(others, ['a', 'b', 'c']);

    begin(board).finish();

    expect(saved(board)).toEqual([
      { op: 'set', object: 'b', props: { x: 220, y: 0 } },
      { op: 'set', object: 'c', props: { x: 440, y: 30 } },
    ]);
  });

  it('ZFL-08 AK7: with a frame should take its content along', () => {
    const others = [
      testObject('f', 'frame', { x: 300, y: 50, width: 500, height: 500 }),
      note('n', 310, 60, { parent: 'f' }),
    ];
    const board = select(others, ['a', 'f']);

    begin(board).finish();

    expect(saved(board)).toEqual([
      { op: 'set', object: 'f', props: { x: 220, y: 0 } },
      { op: 'set', object: 'n', props: { x: 230, y: 10 } },
    ]);
  });

  it('ZFL-08 AK7: with a mind map should leave room for all of its topics', () => {
    const others = [
      testObject('root', 'mindmap_node', { x: 300, y: 0 }, 'Root'),
      testObject('topic', 'mindmap_node', { branch: 'root', order: 'V1' }, 'Topic'),
      note('b', 320, 300),
    ];
    const board = select(others, ['root', 'topic', 'b']);
    const session = begin(board);
    session.step(-1);
    session.step(-1);

    const map = ['root', 'topic'].flatMap((id) => board.scene.get(id)?.rect ?? []);
    const bottom = Math.max(...map.map(({ y, height }) => y + height));
    const [, top = 0] = placesOf(board, 'b')[0] ?? [];

    expect(session.columns).toBe(1);
    expect(top - bottom).toBeCloseTo(20, 2);
  });
});

describe('a grid within a frame', () => {
  const inFrame = { parent: 'f' };
  const framed = [
    testObject('f', 'frame', { x: 1000, y: 0, width: 640, height: 700 }),
    note('p', 1200, 10, inFrame),
    note('q', 1250, 80, inFrame),
    note('r', 1300, 200, inFrame),
  ];

  it('ZFL-08 AK7: with everything pulled wide should stay in the frame', () => {
    const board = select(framed, ['p', 'q', 'r']);
    const session = begin(board);
    session.widen(5_000);

    session.finish();

    expect(session.columns).toBe(3);
    expect(saved(board)).toHaveLength(3);
    expect(saved(board)).toEqual(
      expect.arrayContaining([
        { op: 'set', object: 'p', props: { x: 1000 } },
        { op: 'set', object: 'q', props: { x: 1220, y: 10 } },
        { op: 'set', object: 'r', props: { x: 1440, y: 10 } },
      ]),
    );
  });

  it('ZFL-08 AK7: with room for two columns only should offer no third one', () => {
    const [frame, ...notes] = framed;
    const narrow = testObject('f', 'frame', { ...frame?.props, width: 600 });
    const board = select([narrow, ...notes], ['p', 'q', 'r']);
    const session = begin(board);

    session.widen(5_000);

    expect(session.columns).toBe(2);
  });
});
