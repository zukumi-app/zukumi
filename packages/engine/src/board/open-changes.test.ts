import { kinds, type BoardObject, type Id, type Operation } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { Command, Intent } from '../contract.ts';
import { freePlaceNear, takenPlaces } from '../scene/placement.ts';
import { type Apart, OpenScene } from '../scene/open-scene.ts';
import { testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';

type Board = ReturnType<typeof setUp>;

/** Which own hidden notes there are, and whether changes are worked out without them. */
type Mode = 'without' | 'with' | 'counted';

/** From one point of the board to another. */
type Way = readonly [from: readonly [number, number], to: readonly [number, number]];

const isOwn = (id: Id): boolean => id.startsWith('own');

/** An own hidden note above everything else. */
function own(x: number, y: number, name = 'own'): BoardObject {
  return testObject(name, 'note', { x, y, order: 'V00009' });
}

function shape(id: Id, x: number, y: number, order = 'V00001'): BoardObject {
  return testObject(id, 'shape', { x, y, width: 100, height: 100, order });
}

/** From the left to the right above the middle of the canvas. */
const lineAcross = {
  ...connectorLook,
  start: { object: null, anchor: null, x: -450, y: -200 },
  end: { object: null, anchor: null, x: 450, y: -200 },
  order: 'V00001',
};
const line = testObject('line', 'connector', { ...lineAcross, route: 'straight' });
/** Runs around whatever is in its way. */
const elbow = testObject('line', 'connector', { ...lineAcross, route: 'elbow' });

interface Case {
  readonly open: readonly BoardObject[];
  /** Lies where it would make a difference. */
  readonly hidden: readonly BoardObject[];
  readonly act: (board: Board) => void;
}

/** From now on, the scene knows what only this person sees. */
function hide(board: Board, apart: Apart | null = { has: isOwn, takesNotes: true }): void {
  board.settings.apart = apart;
  board.scene.load(board.document);
  board.scene.route(Infinity);
}

/** What others would get because of an action. */
function sentBy({ open, hidden, act }: Case, mode: Mode): unknown[] {
  const board = setUp(...open, ...(mode === 'without' ? [] : hidden));
  const apart = mode === 'counted' ? null : { has: isOwn, takesNotes: true };
  hide(board, apart);
  const scene = new OpenScene(board.scene, () => apart);
  Object.assign(board.surroundings, {
    freePlace: (size: { width: number; height: number }) =>
      freePlaceNear({ x: 0, y: 0 }, size, takenPlaces(scene.layers)),
  });
  act(board);
  return board.intents.flatMap(openPartOf);
}

function openPartOf(intent: Intent): unknown[] {
  if (intent.type === 'write' || intent.type === 'stop_writing') return [];
  if (intent.type !== 'commit') return [intent];
  const operations = intent.operations.filter(({ object }: Operation) => !isOwn(object));
  return operations.length === 0 ? [] : [operations];
}

/** From one point of the board to another. The middle of the canvas is its origin. */
function drag(board: Board, from: readonly [number, number], to: readonly [number, number]): void {
  const at = ([x, y]: readonly [number, number]) => [x + 500, y + 300] as const;
  board.send('pointerdown', ...at(from));
  board.send('pointermove', ...at([from[0] + 20, from[1] + 20]));
  board.send('pointermove', ...at(to));
  board.send('pointerup', ...at(to));
}

function run(board: Board, command: Command): void {
  board.interaction.run({ type: 'select_all' });
  board.interaction.run(command);
}

function insertStep(board: Board): void {
  const { templates } = board.settings;
  const shape = { kind: 'shape', props: kinds.shape.defaults() } as const;
  Object.assign(board.settings, { templates: { ...templates, shape } });
  board.selection.set(['line'], 'pointer');
  board.interaction.run({ type: 'insert_step' });
}

const cases: Record<string, Case> = {
  'an object dragged close to its edge': {
    open: [shape('s', -400, -250)],
    hidden: [own(-247, 100)],
    act: (board) => {
      drag(board, [-350, -200], [-200, -200]);
    },
  },
  'an object laid on it': {
    open: [
      testObject('n', 'note', { x: -400, y: -250, order: 'V00001' }),
      shape('t', 300, 200, 'V00005'),
    ],
    hidden: [own(-100, -250)],
    act: (board) => {
      drag(board, [-300, -150], [-10, -150]);
    },
  },
  'a new object beside it': {
    open: [],
    hidden: [own(-396, -290)],
    act: (board) => {
      board.interaction.setTool('card', false);
      board.send('pointermove', 200, 200);
      board.send('pointerdown', 200, 200);
      board.send('pointerup', 200, 200);
    },
  },
  'a new object in a free place': {
    open: [],
    hidden: [own(-300, -100)],
    act: (board) => {
      board.interaction.setTool('card', false);
      board.interaction.run({ type: 'place_at_center' });
    },
  },
  'a connector that ends there': {
    open: [shape('s', -400, -250)],
    hidden: [own(200, -250)],
    act: (board) => {
      board.interaction.setTool('connector', false);
      drag(board, [-350, -200], [300, -150]);
    },
  },
  'a connector that begins there': {
    open: [shape('s', -400, -250)],
    hidden: [own(200, -250)],
    act: (board) => {
      board.interaction.setTool('connector', false);
      drag(board, [300, -150], [-350, -200]);
    },
  },
  'another object beside one': {
    open: [shape('s', -400, -250)],
    hidden: [own(-250, -300)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      board.interaction.run({ type: 'follow', side: 'right' });
    },
  },
  'room made in front of it': {
    open: [shape('s', -400, -250), shape('t', 350, -250)],
    hidden: [own(-280, -250)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      Object.assign(board.surroundings, {
        selectionBounds: { x: 100, y: 50, width: 100, height: 100 },
      });
      const room = board.interaction.makeRoom('x');
      room.widen(-600);
      room.finish();
    },
  },
  'a frame it lies in moved': {
    open: [
      testObject('f', 'frame', { x: -450, y: -280, width: 300, height: 300, order: 'V00001' }),
    ],
    hidden: [
      testObject('own', 'note', { x: -397, y: -200, parent: 'f', order: 'V00009' }),
      own(-247, 100, 'own-2'),
    ],
    act: (board) => {
      board.selection.set(['f'], 'pointer');
      drag(board, [-449, -150], [-249, -150]);
    },
  },
  'everything aligned': {
    open: [shape('s', -300, -250), shape('t', 200, 150)],
    hidden: [own(-480, -100)],
    act: (board) => {
      run(board, { type: 'align', to: 'left' });
    },
  },
  'everything distributed': {
    open: [shape('s', -300, -250), shape('t', -100, 150), shape('u', 350, 0)],
    hidden: [own(-480, -100)],
    act: (board) => {
      run(board, { type: 'distribute', along: 'x' });
    },
  },
  'everything framed': {
    open: [shape('s', -300, -250), shape('t', 200, 150)],
    hidden: [own(-900, -100)],
    act: (board) => {
      run(board, { type: 'frame_selection' });
    },
  },
  'everything grouped': {
    open: [],
    hidden: [own(-480, -100)],
    act: (board) => {
      run(board, { type: 'group' });
    },
  },
  'an object brought to the top': {
    open: [shape('s', -300, -250), shape('t', 200, 150, 'V00002')],
    hidden: [own(-480, -100)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      board.interaction.run({ type: 'to_top' });
    },
  },
  'it laid on a connector': {
    open: [line],
    hidden: [own(-400, 50)],
    act: (board) => {
      drag(board, [-300, 150], [-300, -200]);
    },
  },
  'a step inserted into a connector': {
    open: [line],
    hidden: [own(100, 100)],
    act: insertStep,
  },
  'an object laid on a connector it lies on': {
    open: [elbow, shape('s', -400, 100, 'V00002')],
    hidden: [own(-100, -270)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      drag(board, [-350, 150], [250, -200]);
    },
  },
  'an object laid where a connector would run around it': {
    open: [elbow, shape('s', -400, 100, 'V00002')],
    hidden: [own(-100, -270)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      drag(board, [-350, 150], [0, -286]);
    },
  },
  'the open stack it lies on aligned': {
    open: [
      testObject('k', 'stack', { x: -400, y: -250, fan: 'open', order: 'V00001' }),
      testObject('n', 'note', { parent: 'k', rank: 'V00003', order: 'V00002' }),
      shape('s', -300, 150),
    ],
    hidden: [testObject('own', 'note', { parent: 'k', rank: 'V00001', order: 'V00009' })],
    act: (board) => {
      run(board, { type: 'align', to: 'right' });
    },
  },
  'an object made larger close to its edge': {
    open: [shape('s', -400, -250)],
    hidden: [own(-197, 0)],
    act: (board) => {
      board.selection.set(['s'], 'pointer');
      drag(board, [-300, -200], [-200, -200]);
    },
  },
};

describe.each(Object.entries(cases))('with an own hidden note and %s', (_name, action) => {
  it('WRK-05 AK3: should send others the same as without the note', () => {
    const sent = sentBy(action, 'with');

    expect(sent).toEqual(sentBy(action, 'without'));
    expect(JSON.stringify(sent)).not.toContain('own');
  });

  // Otherwise the note would lie where it makes no difference, and the case would prove nothing.
  it('should send something else if the note counted', () => {
    expect(sentBy(action, 'counted')).not.toEqual(sentBy(action, 'without'));
  });
});

it('WRK-05 AK3: with open and hidden objects chosen together should select only the open ones', () => {
  const { selection, settings, interaction } = setUp(shape('s', -400, -250), own(200, 100));
  settings.apart = { has: isOwn, takesNotes: true };

  interaction.run({ type: 'select_all' });
  const all = selection.ids;
  selection.set(['own'], 'pointer');

  expect(all).toEqual(['a', 's']);
  expect(selection.ids).toEqual(['own']);
});

it('with nothing apart should work changes out from everything', () => {
  const { scene } = setUp(own(200, 100));

  expect(new OpenScene(scene, () => null).layers).toBe(scene.layers);
});

describe('while new notes are hidden', () => {
  function setUpHiding(...objects: BoardObject[]): Board {
    const board = setUp(...objects);
    hide(board);
    return board;
  }

  const stack = testObject('k', 'stack', { x: -400, y: -250, order: 'V00001' });
  const stacked = testObject('n', 'note', { parent: 'k', rank: 'V00003', order: 'V00002' });
  /** What the only change of an object says about its place in a stack. */
  const placeInStack = ({ intents }: Board): unknown[] =>
    intents.flatMap((intent) =>
      intent.type === 'commit'
        ? intent.operations.flatMap((operation) => ('props' in operation ? operation.props : []))
        : [],
    );

  it('NOT-10 AK1, WRK-05 AK3: with a new note placed on a stack should lay it there without adding it', () => {
    const board = setUpHiding(stack, stacked);
    board.interaction.setTool('note', false);

    board.send('pointerdown', 200, 150);
    board.send('pointerup', 200, 150);

    const [props] = placeInStack(board);
    expect(props).toMatchObject({ x: -400, y: -250 });
    expect(props).not.toHaveProperty('rank', expect.any(String));
    expect(props).not.toHaveProperty('parent', 'k');
  });

  it('NOT-10 AK1, WRK-05 AK3: with a hidden note dragged onto a stack should lay it there without adding it', () => {
    const board = setUpHiding(stack, stacked, own(200, 0));

    drag(board, [300, 100], [-300, -150]);

    const [props] = placeInStack(board);
    expect(props).toMatchObject({ x: -400, y: -250 });
    expect(props).not.toHaveProperty('rank');
    expect(props).not.toHaveProperty('parent');
  });

  it('WRK-05 AK3: with a new note placed on a connector should leave the connector as it is', () => {
    const board = setUpHiding(line);
    board.interaction.setTool('note', false);

    board.send('pointerdown', 500, 100);
    board.send('pointerup', 500, 100);

    const [placed] = board.intents;
    expect(placed).toMatchObject({ type: 'commit', operations: [{ op: 'create', kind: 'note' }] });
    expect(placed).toHaveProperty('operations.length', 1);
  });

  it.each(['mouse', 'touch'])(
    'WRK-05 AK3: with a new note dragged onto a connector by %s should leave the connector as it is',
    (pointerType) => {
      const board = setUpHiding(line);
      board.interaction.setTool('note', false);

      board.send('pointerdown', 300, 400, { pointerType });
      board.send('pointermove', 400, 250, { pointerType });
      board.send('pointermove', 500, 100, { pointerType });
      board.send('pointerup', 500, 100, { pointerType });

      const changed = board.intents.flatMap((intent) =>
        intent.type === 'commit' ? intent.operations.map(({ op }) => op) : [],
      );
      expect(changed).toEqual(['create']);
    },
  );

  it('WRK-05 AK3: with a step inserted between notes should add a shape everybody sees', () => {
    const [from, to] = ['from', 'to'].map((id, index) =>
      testObject(id, 'note', { x: index * 600 - 400, y: -280, order: `V0000${String(index + 2)}` }),
    );
    if (from === undefined || to === undefined) throw new Error('Two notes are needed');
    const between = {
      start: { object: 'from', anchor: null, x: -200, y: -200 },
      end: { object: 'to', anchor: null, x: 200, y: -200 },
    };
    const props = { ...line.props, ...between };
    const board = setUpHiding(from, to, { ...line, props } as BoardObject);

    insertStep(board);

    const [inserted] = board.intents;
    const created = inserted?.type === 'commit' ? inserted.operations.flatMap(kindOf) : [];
    expect(created).toEqual(['shape', 'connector']);
  });
});

describe('while lines are dragged over an own hidden note', () => {
  const ranked = <Size extends object>(at: number, size: Size) => ({
    rank: `V0000${String(at)}`,
    ...size,
  });
  const place = { x: -450, y: -250, order: 'V00001' };
  const lanes = testObject('l', 'lanes', {
    ...{ ...place, length: 400 },
    'lanes/1': ranked(1, { size: 100 }),
    'lanes/2': ranked(2, { size: 100 }),
  });
  const table = testObject('l', 'table', {
    ...place,
    ...{ 'rows/1': ranked(1, { height: 100 }), 'rows/2': ranked(2, { height: 100 }) },
    ...{ 'columns/1': ranked(1, { width: 200 }), 'columns/2': ranked(2, { width: 200 }) },
  });
  const kanban = testObject('l', 'kanban', {
    ...{ ...place, height: 300 },
    'columns/1': ranked(1, { width: 200 }),
    'columns/2': ranked(2, { width: 200 }),
  });
  /** Lies in the second lane, and above the lower right cell of the table. */
  const note = testObject('own', 'note', {
    ...{ x: -240, y: -140, scale: 0.4, parent: 'l', order: 'V00009' },
  });

  /** Everything that is sent, also about the note itself. */
  function sent(object: BoardObject, [from, to]: Way, mode: Mode): readonly Intent[] {
    const board = setUp(object, ...(mode === 'without' ? [] : [note]));
    hide(board, mode === 'counted' ? null : undefined);
    board.selection.set(['l'], 'pointer');
    drag(board, from, to);
    return board.intents;
  }

  // Lanes take along what lies in them. Worked out from everything the person sees, the change
  // would name the hidden note, so it has to come from what everybody sees.
  it.each<[string, BoardObject, Way]>([
    [
      'the size of a lane',
      lanes,
      [
        [-360, -150],
        [-360, -90],
      ],
    ],
    [
      'the place of a lane',
      lanes,
      [
        [-438, -200],
        [-438, -100],
      ],
    ],
    [
      'the width of a column',
      table,
      [
        [-250, -120],
        [-190, -120],
      ],
    ],
    [
      'the place of a column',
      table,
      [
        [-350, -250],
        [-100, -250],
      ],
    ],
    [
      'the height of a row',
      table,
      [
        [-300, -150],
        [-300, -100],
      ],
    ],
    [
      'the width of a kanban column',
      kanban,
      [
        [-232, 0],
        [-180, 0],
      ],
    ],
  ])('WRK-05 AK3: with %s changed should send the same as without the note', (_, object, way) => {
    const withNote = sent(object, way, 'with');

    expect(withNote).toHaveLength(1);
    expect(withNote).toEqual(sent(object, way, 'without'));
  });

  it('should name the note if it counted', () => {
    const way: Way = [
      [-360, -150],
      [-360, -90],
    ];

    expect(JSON.stringify(sent(lanes, way, 'counted'))).toContain('own');
  });
});

function kindOf(operation: Operation): string[] {
  return operation.op === 'create' ? [operation.kind] : [];
}
