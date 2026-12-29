import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { OpenScene } from '../scene/open-scene.ts';
import { changedObject, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';
import {
  type Way,
  isOwn,
  own,
  shape,
  line,
  sentBy,
  drag,
  insertStep,
  cases,
  setUpHiding,
  stack,
  stacked,
  placeInStack,
  lanes,
  table,
  kanban,
  sent,
  kindOf,
} from './test-support/open-changes.ts';

describe.each(Object.entries(cases))('with an own hidden note and %s', (...[, action]) => {
  it('WRK-05 AK3: should send others the same as without the note', () => {
    const changes = sentBy(action, 'with');

    expect(changes).toEqual(sentBy(action, 'without'));
    expect(JSON.stringify(changes)).not.toContain('own');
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
  const board = setUpHiding(from, to, changedObject(line, props));

  insertStep(board);

  const [inserted] = board.intents;
  const created = inserted?.type === 'commit' ? inserted.operations.flatMap(kindOf) : [];
  expect(created).toEqual(['shape', 'connector']);
});

// Lanes take along what lies in them. Worked out from everything the person sees, the change
// would name the hidden note, so it has to come from what everybody sees.
it.each<[string, BoardObject, Way]>([
  [
    'the size of a lane',
    lanes,
    [
      [-340, -150],
      [-340, -90],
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
])('WRK-05 AK3: with %s changed should send the same as without the note', (...[, object, way]) => {
  const withNote = sent(object, way, 'with');

  expect(withNote).toHaveLength(1);
  expect(withNote).toEqual(sent(object, way, 'without'));
});

it('should name the note if it counted', () => {
  const way: Way = [
    [-340, -150],
    [-340, -90],
  ];

  expect(JSON.stringify(sent(lanes, way, 'counted'))).toContain('own');
});
