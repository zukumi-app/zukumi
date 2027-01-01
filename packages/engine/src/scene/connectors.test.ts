import type { BoardObject, Id, ObjectOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { Way } from '../kinds/kind-view.ts';
import { looseObject, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

type Route = ObjectOf<'connector'>['props']['route'];

const free = (x: number, y: number) => ({ object: null, anchor: null, x, y });
const fixedTo = (object: Id) => ({ object, anchor: null, x: 0, y: 0 });

function connector(route: Route, start: object, end: object): BoardObject {
  return looseObject('c', 'connector', { route, start, end });
}

/** Two notes, 200 wide and high, with room for a third one between them. */
const [left, right] = [testObject('a', 'note'), testObject('b', 'note', { x: 800 })];

function sceneOf(...objects: BoardObject[]): { scene: Scene; document: TestDocument } {
  const document = new TestDocument(...objects);
  const scene = new Scene(() => undefined);
  scene.load(document);
  scene.route(Infinity);
  return { scene, document };
}

function wayOf(scene: Scene): Way {
  return scene.get('c')?.way ?? [];
}

/** First and last place of a way. */
function endsOf(way: Way): (readonly unknown[] | undefined)[] {
  return [way[0]?.slice(-2), way.at(-1)?.slice(-2)];
}

it('OBJ-04 AK1: with two objects should connect the sides closest to each other', () => {
  const { scene } = sceneOf(connector('straight', fixedTo('a'), fixedTo('b')), left, right);

  expect(endsOf(wayOf(scene))).toEqual([
    [200, 100],
    [800, 100],
  ]);
});

it('Q-02: with objects dragged together with their connector should keep how all of them are drawn', () => {
  const { scene, document } = sceneOf(
    left,
    right,
    testObject('d', 'note', { x: 400, y: 20 }),
    connector('elbow', fixedTo('a'), fixedTo('b')),
  );
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.route(Infinity);
  const drawn = () => scene.layers.map((entry) => scene.groupOf(entry).items);
  for (const entry of scene.layers) scene.layOut(entry);
  const before = drawn();
  const ids = ['a', 'b', 'd'];
  for (const id of ids) {
    const object = document.get(id);
    if (object?.kind !== 'note') throw new Error('There is no such note.');
    const { x, y } = object.props;
    document.put({ ...object, props: { ...object.props, x: x + 40, y: y + 5 } });
  }

  scene.refresh(ids);

  expect(drawn().every((items, index) => items === before[index])).toBe(true);
  expect(scene.route(0)).toBe(false);
  expect(scene.layers.some((entry) => scene.layOut(entry))).toBe(false);
});

it('Q-01: with titles that grow in a smaller view should leave the ways as they are', () => {
  const between = testObject('d', 'note', { x: 400, y: 20 });
  const frame = testObject('f', 'frame', { x: -100, y: -100, width: 1400, height: 600 }, 'Plan');
  const { scene } = sceneOf(
    frame,
    left,
    right,
    between,
    connector('elbow', fixedTo('a'), fixedTo('b')),
  );
  const [before, title] = [scene.get('c'), scene.get('f')?.extent];

  scene.setZoom(0.1);

  expect(scene.get('c')).toBe(before);
  expect(scene.get('f')?.extent.height).toBeGreaterThan(title?.height ?? Infinity);
});

it('OBJ-04 AK1: with an obstacle that comes, moves and goes should always run around it', () => {
  const { scene, document } = sceneOf(left, right, connector('elbow', fixedTo('a'), fixedTo('b')));
  const straight = wayOf(scene);
  const ways = [
    { x: 400, y: 20 },
    { x: 400, y: 5000 },
  ].map((place) => {
    document.put(testObject('d', 'note', place));
    scene.refresh(['d']);
    scene.route(Infinity);
    return wayOf(scene);
  });

  expect(ways[0]).not.toEqual(straight);
  expect(ways[1]).toEqual(straight);
});

it('OBJ-04 AK5: with a label should name the room it takes in the middle of the line', () => {
  const ends = { start: free(0, 100), end: free(1000, 100) };
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(
    new TestDocument(
      testObject('c', 'connector', { route: 'straight', fontSize: 16, ...ends }, 'Idee'),
    ),
  );
  scene.route(Infinity);
  const entry = scene.get('c');

  const middle = entry === undefined ? undefined : scene.middleOf(entry);

  // Four letters of 8 units in one line.
  expect(middle).toEqual({ x: 484, y: 89.5, width: 32, height: 21 });
});

it.each([
  ['level', 'its height', { x: 0, y: 89.5, width: 1000, height: 21 }],
  ['across', 'its length', { x: 0, y: 84, width: 1000, height: 32 }],
] as const)(
  'OBJ-04 AK5: with a label that stands %s should add %s to the outline of the line',
  (textDirection, _part, expected) => {
    const ends = { start: free(0, 100), end: free(1000, 100) };
    const { scene } = sceneOf();
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    const look = { route: 'straight', fontSize: 16, textDirection, ...ends } as const;
    scene.load(new TestDocument(testObject('c', 'connector', look, 'Idee')));
    scene.route(Infinity);
    const entry = scene.get('c');

    const outline = entry === undefined ? undefined : scene.outlineOf(entry);

    expect(outline?.x).toBeCloseTo(expected.x);
    expect(outline?.y).toBeCloseTo(expected.y);
    expect(outline?.width).toBeCloseTo(expected.width);
    expect(outline?.height).toBeCloseTo(expected.height);
  },
);

it('OBJ-04 AK2: with a target moved should stay attached to it', () => {
  const { scene, document } = sceneOf(
    left,
    right,
    connector('straight', fixedTo('a'), fixedTo('b')),
  );

  document.put(testObject('b', 'note', { x: 800, y: 300 }));
  scene.refresh(['b']);

  expect(endsOf(wayOf(scene))[1]).toEqual([800, 400]);
});

it('OBJ-04 AK2: with a target made larger should end at its new outline', () => {
  const { scene } = sceneOf(left, right, connector('straight', fixedTo('a'), fixedTo('b')));

  scene.override('a', testObject('a', 'note', { scale: 2 }));

  expect(endsOf(wayOf(scene))[0]).toEqual([400, 200]);
});

it.each([
  ['a note turned into a shape', 'note', {}, 'shape', 200],
  ['a shape turned into another one', 'shape', { variant: 'rectangle' }, 'shape', 200],
] as const)(
  'OBJ-04 AK2, OBJ-03 AK2, OBJ-14 AK5: with %s should keep its connector, at the new outline',
  (...[, kind, props, next, edge]) => {
    const size = { width: 200, height: 200 };
    const before = testObject('a', kind, kind === 'shape' ? { ...props, ...size } : props);
    const ends = [fixedTo('a'), fixedTo('b')] as const;
    const { scene, document } = sceneOf(before, right, connector('straight', ...ends));
    const start = endsOf(wayOf(scene))[0];

    document.put(testObject('a', next, { variant: 'triangle', ...size }));
    scene.refresh(['a']);

    expect(start).toEqual([edge, 100]);
    // Half way up a triangle is only half as wide.
    expect(endsOf(wayOf(scene))[0]).toEqual([150, 100]);
  },
);

it('OBJ-04 AK1: with an object put in the way should run around it', () => {
  const { scene, document } = sceneOf(left, right, connector('elbow', fixedTo('a'), fixedTo('b')));
  const before = scene.get('c')?.rect;

  document.put(testObject('d', 'note', { x: 400 }));
  scene.refresh(['d']);
  scene.route(Infinity);

  // Straight ahead at first, and then above or below the new note.
  expect(before?.height).toBe(0);
  const { y = 0, height = 0 } = scene.get('c')?.rect ?? {};
  expect(y < 0 || y + height > 200).toBe(true);
});

it('OBJ-04 AK1: with the object in the way deleted should run straight again', () => {
  const { scene, document } = sceneOf(
    left,
    right,
    testObject('d', 'note', { x: 400 }),
    connector('elbow', fixedTo('a'), fixedTo('b')),
  );
  const before = scene.get('c')?.rect.height ?? 0;

  document.remove('d');
  scene.refresh(['d']);
  scene.route(Infinity);

  expect(before).toBeGreaterThan(0);
  expect(scene.get('c')?.rect.height).toBe(0);
});

it('OBJ-04 AK1: with a frame around both objects should not avoid it', () => {
  const frame = testObject('f', 'frame', { x: -100, y: -100, width: 1200, height: 400 });

  const { scene } = sceneOf(frame, left, right, connector('elbow', fixedTo('a'), fixedTo('b')));

  expect(scene.get('c')?.rect.height).toBe(0);
});

it('OBJ-04 AK7: with free ends should lie where they were put', () => {
  const { scene } = sceneOf(connector('straight', free(-50, 20), free(300, 70)));

  expect(scene.get('c')?.rect).toEqual({ x: -50, y: 20, width: 350, height: 50 });
});

it('OBJ-05, ZFL-04 AK4: with a point on the title above a frame should find the frame', () => {
  const scene = new Scene(() => undefined);
  const props = { x: 0, y: 0, width: 400, height: 300 };
  scene.load(new TestDocument(testObject('f', 'frame', props, 'Rückblick')));

  const found = scene.objectAt({ x: 20, y: -15 }, 0);

  expect(found?.object.id).toBe('f');
  // The title is no part of the size, but counts as soon as only it is on the screen.
  expect(found?.rect).toEqual(props);
  expect(scene.within({ x: 0, y: -50, width: 100, height: 40 })).toHaveLength(1);
});

it('with objects given should find the connectors that end there', () => {
  const { scene } = sceneOf(left, right, connector('straight', fixedTo('a'), free(500, 500)));

  const found = (['a', 'b'] as const).map((id) => scene.connectorsAt(new Set([id])).length);

  expect(found).toEqual([1, 0]);
});
