import {
  type BoardObject,
  encodeStroke,
  type Id,
  layerOrder,
  type Operation,
  type Point,
} from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { withSentProps } from '../assembled.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { layDownOperations } from './commands.ts';
import { withHolders } from './saving.ts';

const line = encodeStroke(
  [0, 60, 120].map((x) => ({ x, y: 10, pressure: 0.5 })),
  { x: 0, y: 0 },
);

/** What is saved when a person has dragged objects of a board. */
function layDown(document: TestDocument, ids: Id[], by: Point): Operation[] {
  const scene = new Scene(() => undefined);
  scene.load(document);
  return layDownOperations(scene, document, ids, by);
}

const orderOf = ({ order }: Readonly<Record<string, unknown>>): string =>
  typeof order === 'string' ? order : '';

it('with a note laid under a stroke should put it above the other note and below the stroke', () => {
  const document = new TestDocument(
    testObject('note', 'note', { order: 'V00001' }),
    testObject('other', 'note', { order: 'V00002', x: 300 }),
    testObject('stroke', 'stroke', { order: 'V00003', x: 300, y: 20, points: line }),
  );

  const [operation] = layDown(document, ['note'], { x: 200, y: 0 });

  const order = operation?.op === 'set' ? String(operation.props['order']) : '';
  expect(order > 'V00002' && order < 'V00003').toBe(true);
});

it('with a note laid on nothing but a stroke should keep its layer', () => {
  const document = new TestDocument(
    testObject('note', 'note', { order: 'V00001' }),
    testObject('stroke', 'stroke', { order: 'V00002', x: 300, y: 20, points: line }),
  );

  const operations = layDown(document, ['note'], { x: 200, y: 0 });

  expect(operations).toEqual([{ op: 'set', object: 'note', props: { x: 200, y: 0 } }]);
});

it('with a note and the stroke on it laid on another note should keep the stroke on top', () => {
  const document = new TestDocument(
    testObject('note', 'note', { order: 'V00001' }),
    testObject('stroke', 'stroke', { order: 'V00002', x: 10, y: 20, points: line }),
    testObject('other', 'note', { order: 'V00003', x: 300 }),
  );

  const orders = new Map(
    layDown(document, ['stroke', 'note'], { x: 200, y: 0 }).map((operation) =>
      operation.op === 'set' ? [operation.object, orderOf(operation.props)] : ['', ''],
    ),
  );

  const [note = '', stroke = ''] = [orders.get('note'), orders.get('stroke')];
  expect(note > 'V00003' && note < stroke).toBe(true);
});

it.each([
  { kind: 'shape', object: testObject('upper', 'shape', { order: 'V00005', x: 0, y: 500 }) },
  {
    kind: 'stroke',
    object: testObject('upper', 'stroke', { order: 'V00005', x: 10, y: 20, points: line }),
  },
])(
  'with a $kind held together with a note, but above all others already, should leave it there',
  ({ object }) => {
    const document = new TestDocument(
      testObject('note', 'note', { order: 'V00001' }),
      testObject('other', 'note', { order: 'V00003', x: 300 }),
      testObject('far', 'note', { order: 'V00004', x: 3000 }),
      object,
    );

    const orders = new Map(
      layDown(document, ['note', 'upper'], { x: 200, y: 0 }).map((operation) =>
        operation.op === 'set' ? [operation.object, orderOf(operation.props)] : ['', ''],
      ),
    );

    const note = orders.get('note') ?? '';
    expect(note > 'V00003' && note < 'V00004').toBe(true);
    expect(orders.get('upper')).toBe('');
  },
);

it.each([
  testObject('beside', 'shape', { order: 'V00002', y: 500 }),
  testObject('beside', 'stroke', { order: 'V00002', y: 500, points: line }),
  testObject('beside', 'image', {
    order: 'V00002',
    y: 500,
    media: 'photo',
    width: 90,
    height: 60,
  }),
  testObject('beside', 'frame', { order: 'V00002', y: 500 }),
])('with a held $kind beside a note should leave it below the others it was below', (object) => {
  const document = new TestDocument(
    testObject('note', 'note', { order: 'V00001' }),
    object,
    testObject('other', 'note', { order: 'V00003', x: 300 }),
    testObject('far', 'note', { order: 'V00004', x: 3000 }),
  );

  const orders = new Map(
    layDown(document, ['note', 'beside'], { x: 200, y: 0 }).map((operation) =>
      operation.op === 'set' ? [operation.object, orderOf(operation.props)] : ['', ''],
    ),
  );

  expect((orders.get('note') ?? '') > 'V00003').toBe(true);
  expect(orders.get('beside')).toBe('');
});

it('with a held shape right above the other note should put the note between them', () => {
  const document = new TestDocument(
    testObject('note', 'note', { order: 'V00001' }),
    testObject('other', 'note', { order: 'V00003', x: 300 }),
    testObject('upper', 'shape', { order: 'V00004', x: 0, y: 500 }),
  );

  const [first] = layDown(document, ['note', 'upper'], { x: 200, y: 0 });

  const order = first?.op === 'set' ? orderOf(first.props) : '';
  expect(order > 'V00003' && order < 'V00004').toBe(true);
});

const around = { width: 900, height: 700 };
const note = testObject('note', 'note', { order: 'V00001' });
const frame = testObject('frame', 'frame', { order: 'V00003', x: 1000, ...around });
const content = testObject('content', 'note', { order: 'V00002', x: 1020, parent: 'frame' });
const last = testObject('last', 'note', { order: 'V00009', x: 5000 });

/** From bottom to top, as everybody sees them after the change is saved. */
function layersAfter(objects: BoardObject[], ids: Id[], by: Point): Id[] {
  const document = new TestDocument(...objects);
  const operations = withHolders(layDown(document, ids, by), document, () => undefined);
  for (const operation of operations) {
    const object = document.get(operation.object);
    if (operation.op !== 'set' || object === undefined) continue;
    document.put(withSentProps(object, operation.props));
  }
  return layerOrder([...document.ids()].flatMap((id) => document.get(id) ?? [])).map(
    ({ id }) => id,
  );
}

describe('onto a frame drawn around objects that were there before', () => {
  it('OBJ-05: with a note laid on free space in it should put the note above the frame', () => {
    const layers = layersAfter([note, content, frame, last], ['note'], { x: 1500, y: 400 });

    expect(layers).toEqual(['frame', 'note', 'content', 'last']);
  });

  it('with a note laid partly on what it holds should put the note above both', () => {
    const layers = layersAfter([note, content, frame, last], ['note'], { x: 880, y: 0 });

    expect(layers).toEqual(['frame', 'content', 'note', 'last']);
  });

  it.each([
    { place: 'free space', by: { x: 0, y: 900 }, expected: ['note', 'content', 'frame', 'last'] },
    { place: 'the frame', by: { x: 500, y: 400 }, expected: ['frame', 'note', 'content', 'last'] },
  ])(
    'with something it holds in the hand as well, laid on $place, should keep the order of both',
    ({ by, expected }) => {
      const beside = testObject('note', 'note', { order: 'V00001', x: 700 });

      expect(layersAfter([beside, content, frame, last], ['content', 'note'], by)).toEqual(
        expected,
      );
    },
  );

  it('with a frame in a frame should put the note above the outer one', () => {
    const outer = testObject('outer', 'frame', {
      ...{ order: 'V00005', x: 900, y: -100, width: 1500, height: 1200 },
    });
    const inner = testObject('frame', 'frame', {
      ...{ order: 'V00003', x: 1000, ...around, parent: 'outer' },
    });

    const layers = layersAfter([note, content, inner, outer, last], ['note'], { x: 1020, y: 10 });

    expect(layers).toEqual(['outer', 'frame', 'content', 'note', 'last']);
  });
});

describe('into a frame and out of it', () => {
  it('with a note taken out of a later frame onto another note should put it on top', () => {
    const free = testObject('free', 'note', { order: 'V00002', x: 0 });
    const inside = testObject('inside', 'note', { order: 'V00001', x: 1020, parent: 'frame' });

    const layers = layersAfter([inside, free, frame, last], ['inside'], { x: -970, y: 20 });

    expect(layers).toEqual(['free', 'inside', 'frame', 'last']);
  });

  it('with a note laid under a stroke in a later frame should leave the stroke on top', () => {
    const stroke = testObject('stroke', 'stroke', {
      ...{ order: 'V00002', x: 1300, y: 320, points: line, parent: 'frame' },
    });

    const layers = layersAfter([note, stroke, frame, last], ['note'], { x: 1280, y: 300 });

    expect(layers).toEqual(['frame', 'note', 'stroke', 'last']);
  });

  it('with several notes taken out of it should keep the order they were seen in', () => {
    const free = testObject('free', 'note', { order: 'V00005', x: 0 });
    const lower = testObject('lower', 'note', { order: 'V00001', x: 1020, parent: 'frame' });
    const upper = testObject('upper', 'note', { order: 'V00002', x: 1060, parent: 'frame' });

    const layers = layersAfter([lower, upper, free, frame], ['upper', 'lower'], { x: -970, y: 20 });

    expect(layers).toEqual(['frame', 'free', 'lower', 'upper']);
  });
});
