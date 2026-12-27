import { expect, it } from 'vitest';
import { type Id } from './base.ts';
import { standaloneCopies } from './copies.ts';
import { copyObjects } from './copy.ts';
import { type ConnectorEnd } from './kinds/connector.ts';
import { kinds } from './kinds/index.ts';
import { type BoardObject, type BoardState, type ObjectOf } from './objects.ts';
import { type Operation } from './operations.ts';
import { frameFinder } from './reveal.ts';
import { applyServerChange } from './server-change.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import { alice, boardState, noteObject, objectOf, testId } from './test-support/factories.ts';
import {
  picturesIn,
  releaseContents,
  veiledSince,
  withholdContents,
  withholdObject,
} from './withheld.ts';

const [frame, inner, first, second, outside, line] = [1, 2, 3, 4, 5, 6].map(testId) as [
  Id,
  Id,
  Id,
  Id,
  Id,
  Id,
];
const change = { transaction: testId(0x101) };
const free = { object: null, anchor: null };

/** From 0, 0 to 400, 200. */
function frameObject(id = frame, parent: Id | null = null): ObjectOf<'frame'> {
  return objectOf('frame', id, { width: 400, height: 200, parent }) as ObjectOf<'frame'>;
}

function connectorObject(start: ConnectorEnd, end: ConnectorEnd): BoardObject {
  return objectOf('connector', line, { start, end });
}

function at(object: Id, x = 0, y = 0): ConnectorEnd {
  return { object, anchor: null, x, y };
}

function hide(state: BoardState) {
  const object = state.objects.get(frame);
  if (object?.kind !== 'frame') throw new Error('The test needs a frame');
  const withholding = withholdContents(state, object);
  return { ...withholding, state: applyServerChange(state, withholding.operations, change).state };
}

const content = [
  frameObject(),
  frameObject(inner, frame),
  noteObject(first, { parent: frame }),
  noteObject(second, { parent: inner }),
  noteObject(outside, { x: 1_000 }),
];

it('WRK-13 AK1: with a frame hidden should leave only the frame and what is outside', () => {
  const { state, objects } = hide(boardState(content));

  expect([...state.objects.keys()]).toEqual([frame, outside]);
  expect(objects.map(({ id }) => id).toSorted()).toEqual([inner, first, second]);
  expect(state.objects.get(frame)?.props).toMatchObject({ isVeiled: true });
});

it('WRK-13 AK2: with a new frame that claims to hide something should be an ordinary frame', () => {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000', isVeiled: true };
  const create: Operation = { op: 'create', object: frame, kind: 'frame', props };

  const { state } = acceptedBy([], [create]);

  expect(state.objects.get(frame)?.props).toMatchObject({ isVeiled: false });
});

it('WRK-13 AK5: with the contents shown again should bring back everything as it was', () => {
  const before = boardState(content);
  const { state, ...withheld } = hide(before);

  const shown = applyServerChange(state, releaseContents(state, withheld, frame), change).state;

  const contentsOf = ({ objects }: BoardState) =>
    new Map([...objects].map(([id, { props, texts }]) => [id, { props, texts }]));
  expect(contentsOf(shown)).toEqual(contentsOf(before));
});

it.each([
  ['from the right', { x: 1_000, y: 100 }, { x: 400, y: 100 }],
  ['from below', { x: 200, y: 900 }, { x: 200, y: 200 }],
  ['from inside', { x: 210, y: 100 }, { x: 400, y: 100 }],
  ['from the middle', { x: 200, y: 100 }, { x: 200, y: 0 }],
])(
  'WRK-13 AK6: with a connector %s should end on the border wherever the note lies',
  (_case, point, expected) => {
    const ends = [0, 150].map((x) => {
      const note = noteObject(first, { parent: frame, x, y: x / 2 });
      const { state } = hide(
        boardState([frameObject(), note, connectorObject({ ...free, ...point }, at(first, x, 7))]),
      );
      return state.objects.get(line)?.props;
    });

    expect(ends[0]).toMatchObject({ end: { ...free, ...expected } });
    expect(ends[1]).toEqual(ends[0]);
  },
);

it('WRK-13 AK6: with a connector from an object should forget where it left the object', () => {
  const note = noteObject(first, { parent: frame });
  const connector = connectorObject(at(outside, 1_000, 60), at(first, 180, 90));

  const { state } = hide(
    boardState([frameObject(), note, noteObject(outside, { x: 1_000 }), connector]),
  );

  const props = state.objects.get(line)?.props;
  expect(props).toMatchObject({ start: { object: outside }, end: free });
  expect(JSON.stringify(props)).not.toContain('"x":1000');
});

it('WRK-13 AK6: with a connector that begins inside should free its beginning on the border', () => {
  const note = noteObject(first, { parent: frame });
  const connector = connectorObject(at(first, 180, 90), { ...free, x: 1_000, y: 100 });

  const { state } = hide(boardState([frameObject(), note, connector]));

  expect(state.objects.get(line)?.props).toMatchObject({
    start: { ...free, x: 400, y: 100 },
    end: { ...free, x: 1_000, y: 100 },
  });
});

it('WRK-13 AK6: with a connector that has nothing to do with the frame should leave it alone', () => {
  const connector = connectorObject(at(outside, 1_000, 60), { ...free, x: 2_000, y: 0 });

  const { state, detached } = hide(boardState([...content, connector]));

  expect(detached).toEqual([]);
  expect(state.objects.get(line)?.props).toEqual(connector.props);
});

it('WRK-13 AK2, AK5: with the topic of a mind map hidden should cut its branch outside, and attach it again', () => {
  const topic = objectOf('mindmap_node', first, { parent: frame });
  const branch = objectOf('mindmap_node', second, { x: 1_000, branch: first });
  const { state, ...withheld } = hide(boardState([frameObject(), topic, branch]));
  const meanwhile = state.objects.get(second)?.props;

  const shown = applyServerChange(state, releaseContents(state, withheld, frame), change).state;

  expect(meanwhile).toMatchObject({ branch: null });
  expect(shown.objects.get(second)?.props).toMatchObject({ branch: first });
});

it('WRK-13 AK2: with both ends inside should hide the connector as well', () => {
  const connector = connectorObject(at(first), at(second));

  const { state } = hide(boardState([...content, connector]));

  expect(state.objects.has(line)).toBe(false);
});

it('WRK-13 AK6: with nothing moved should attach the connector again', () => {
  const connector = connectorObject(at(outside, 1_000, 60), at(first, 180, 90));
  const { state, ...withheld } = hide(boardState([...content, connector]));

  const shown = applyServerChange(state, releaseContents(state, withheld, frame), change).state;

  expect(shown.objects.get(line)?.props).toEqual(connector.props);
});

it('WRK-13 AK6: with the end moved meanwhile should leave it where it is', () => {
  const connector = connectorObject({ ...free, x: 900, y: 0 }, at(first));
  const { state, ...withheld } = hide(boardState([...content, connector]));
  const moved = { ...free, x: 700, y: 700 };
  const meanwhile = applyServerChange(
    state,
    [{ op: 'set', object: line, props: { end: moved } }],
    change,
  ).state;

  const shown = applyServerChange(
    meanwhile,
    releaseContents(meanwhile, withheld, frame),
    change,
  ).state;

  expect(shown.objects.get(line)?.props).toMatchObject({ end: moved });
});

it('with something deleted meanwhile should bring back nothing that refers to it', () => {
  const connector = connectorObject(at(outside), at(first));
  const held = { ...connector, props: { ...connector.props, parent: frame } } as BoardObject;
  const { state, ...withheld } = hide(boardState([...content, held]));
  const meanwhile = applyServerChange(state, [{ op: 'delete', object: outside }], change).state;

  const shown = applyServerChange(
    meanwhile,
    releaseContents(meanwhile, withheld, frame),
    change,
  ).state;

  expect(shown.objects.get(line)?.props).toMatchObject({ start: free, end: { object: first } });
});

it('WRK-13 AK5: with a connector deleted meanwhile should bring back everything else', () => {
  const connector = connectorObject(at(outside, 1_000, 60), at(first));
  const { state, ...withheld } = hide(boardState([...content, connector]));
  const meanwhile = applyServerChange(state, [{ op: 'delete', object: line }], change).state;

  const shown = applyServerChange(
    meanwhile,
    releaseContents(meanwhile, withheld, frame),
    change,
  ).state;

  expect([...shown.objects.keys()].toSorted()).toEqual([frame, inner, first, second, outside]);
});

it('WRK-09 AK2: with a new figure of a person meanwhile should not bring back the hidden one', () => {
  const [hidden, newer] = [first, second];
  const figure = (id: Id, parent: Id | null) =>
    objectOf('person_figure', id, { person: alice, parent });
  const { state, ...withheld } = hide(
    boardState([
      frameObject(),
      figure(hidden, frame),
      noteObject(outside, { x: 1_000 }),
      connectorObject(at(outside), at(hidden)),
    ]),
  );
  const withNewer = {
    ...state,
    objects: new Map([...state.objects, [newer, figure(newer, null)] as const]),
  };

  const shown = applyServerChange(withNewer, releaseContents(withNewer, withheld, frame), change);

  expect([...shown.state.objects.keys()].toSorted()).toEqual([frame, newer, outside, line]);
  expect(shown.state.objects.get(line)?.props).toMatchObject({ end: { object: null } });
});

it('ZUS-11 AK2: with a single object hidden should take what it holds along', () => {
  const state = boardState(content);
  const object = state.objects.get(inner);
  if (object === undefined) throw new Error('The test needs the inner frame');

  const { objects } = withholdObject(state, object);

  expect(objects.map(({ id }) => id).toSorted()).toEqual([inner, second]);
});

it('ZUS-11 AK2: with a single object shown again should bring it back with what it holds', () => {
  const before = boardState(content);
  const object = before.objects.get(inner);
  if (object === undefined) throw new Error('The test needs the inner frame');
  const { operations, ...withheld } = withholdObject(before, object);
  const { state } = applyServerChange(before, operations, change);

  const shown = applyServerChange(state, releaseContents(state, withheld, null), change).state;

  expect([...shown.objects.keys()].toSorted()).toEqual([...before.objects.keys()].toSorted());
  expect(shown.objects.get(second)?.props).toEqual(before.objects.get(second)?.props);
});

it('with two frames that hold each other should hide both once', () => {
  const state = boardState([frameObject(frame, inner), frameObject(inner, frame)]);
  const object = state.objects.get(inner);
  if (object === undefined) throw new Error('The test needs the inner frame');

  const { objects } = withholdObject(state, object);

  expect(objects.map(({ id }) => id).toSorted()).toEqual([frame, inner]);
});

it('WRK-13 AK2: with a frame that came to the board hidden should count from then', () => {
  const { state } = hide(boardState([frameObject()]));
  const veiled = state.objects.get(frame);
  if (veiled === undefined) throw new Error('The test needs the frame');
  const arrived = { ...veiled, createdSeq: 7, changedSeqs: {} };

  expect(veiledSince(boardState([arrived]))).toBe(7);
});

it.each([
  ['an image', objectOf('image', first, { media: testId(0x77) }), [testId(0x77)]],
  ['a note', noteObject(first), []],
])('with %s should know which pictures it shows', (_case, object, expected) => {
  expect(picturesIn(object)).toEqual(expected);
});

it('WRK-13 AK2: with contents hidden should know since when', () => {
  const before = boardState(content);

  const { state } = hide(before);

  expect(veiledSince(before)).toBe(0);
  expect(veiledSince(state)).toBe(state.seq);
});

const { author: _, ...noteDefaults } = kinds.note.defaults();
const newNoteProps = { ...noteDefaults, x: 0, y: 0, order: 'V00000' };

/** Even full access does not help. The database still knows a note that was deleted in the frame. */
function resultOf({ objects }: BoardState, operation: Operation) {
  return applyTo([...objects.values()], [operation], {
    right: 'full',
    deleted: new Map([[second, noteObject(second, { parent: frame })]]),
  }).result;
}

it.each<[string, Operation]>([
  ['move the frame', { op: 'set', object: frame, props: { x: 5 } }],
  ['put the frame into another one', { op: 'set', object: frame, props: { parent: inner } }],
  ['delete the frame', { op: 'delete', object: frame }],
  ['put an object into it', { op: 'set', object: outside, props: { parent: frame } }],
  [
    'create an object in it',
    { op: 'create', object: line, kind: 'note', props: { ...newNoteProps, parent: frame } },
  ],
  ['bring back an object that was in it', { op: 'restore', object: second }],
])('WRK-13 AK4: with a hidden frame should let nobody %s', (_case, operation) => {
  const { state } = hide(boardState(content));

  const result = resultOf(state, operation);

  expect(result).toMatchObject({ status: 'rejected', reason: 'protected' });
});

it('WRK-13 AK4: with a hidden frame should let people work on everything else', () => {
  const { state } = hide(boardState(content));

  const result = resultOf(state, { op: 'set', object: outside, props: { x: 5 } });

  expect(result).toMatchObject({ status: 'accepted' });
});

it('with a round over a hidden frame should put no note into it', () => {
  const { state } = hide(boardState(content));
  const area = { frame: null, rect: { x: -1_000, y: -1_000, width: 5_000, height: 5_000 } };
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;

  const frameOf = frameFinder(state.objects, area);

  expect(frameOf({ place: { x: 10, y: 10 }, look })).toBeNull();
});

it.each([
  [
    'a copy',
    (all: BoardObject[]) => copyObjects(all, { newId: () => inner, people: 'kept' }).objects,
  ],
  ['the clipboard', (all: BoardObject[]) => standaloneCopies(all, () => undefined)],
])('with a hidden frame in %s should be an ordinary empty frame', (_case, copyOf) => {
  const { state } = hide(boardState([frameObject()]));

  const [copy] = copyOf([...state.objects.values()]);

  expect(copy?.props).toMatchObject({ isVeiled: false });
});

it('WRK-13: with empty lanes hidden should end a connector beside them at a real place', () => {
  const lanes = objectOf('lanes', first, { length: 400 });
  const connector = connectorObject(at(first), { ...free, x: 1_000, y: 0 });
  const state = boardState([lanes, connector]);

  const { operations } = withholdObject(state, lanes);

  const { props } = applyServerChange(state, operations, change).state.objects.get(line) ?? {};
  expect(props).toMatchObject({ start: { object: null, x: 400, y: 0 } });
});
