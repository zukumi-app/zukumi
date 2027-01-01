import type { BoardObject, ConnectorProps, PathCommand } from '@zukumi/model';
import { expect, it } from 'vitest';
import { looseObject, TestDocument, testObject } from '../test-support.ts';
import type { SceneObject } from './scene-object.ts';
import { Scene } from './scene.ts';

const free = (x: number, y: number) => ({ object: null, anchor: null, x, y });
const plain = { route: 'straight', endTip: 'none' } as const;

const lower = (props: Partial<ConnectorProps> = {}): BoardObject => {
  const ends = { start: free(100, 0), end: free(100, 200) };
  return looseObject('lower', 'connector', { ...plain, ...ends, order: 'V1', ...props });
};
const upper = (props: Partial<ConnectorProps> = {}): BoardObject => {
  const ends = { start: free(0, 100), end: free(200, 100) };
  return looseObject('upper', 'connector', { ...plain, ...ends, order: 'V2', ...props });
};

function sceneOf(...objects: BoardObject[]): { scene: Scene; document: TestDocument } {
  const document = new TestDocument(...objects);
  const scene = new Scene(() => undefined);
  scene.load(document);
  scene.route(Infinity);
  return { scene, document };
}

function entryOf(scene: Scene, id: string): SceneObject {
  const entry = scene.get(id);
  if (entry === undefined) throw new Error('There is no such object.');
  return entry;
}

function pathOf(scene: Scene, id: string): readonly PathCommand[] {
  const [line] = scene.groupOf(entryOf(scene, id)).items;
  return line?.type === 'path' ? line.path : [];
}

const jumps = (scene: Scene, id: string): boolean =>
  pathOf(scene, id).some(([kind]) => kind === 'C');
const bothJump = (scene: Scene): boolean[] => [jumps(scene, 'lower'), jumps(scene, 'upper')];

it('OBJ-04 AK1: with two lines that cross should let only the upper one jump', () => {
  expect(bothJump(sceneOf(lower(), upper()).scene)).toEqual([false, true]);
});

it('OBJ-04 AK1: with jumping switched off for the upper one should let neither jump', () => {
  expect(bothJump(sceneOf(lower(), upper({ jumpsLines: false })).scene)).toEqual([false, false]);
});

it('OBJ-04 AK1: with a curved line below should not jump over it', () => {
  expect(jumps(sceneOf(lower({ route: 'curved' }), upper()).scene, 'upper')).toBe(false);
});

it('OBJ-04 AK1: with the lower line taken away should run straight, and jump once it is back', () => {
  const { scene, document } = sceneOf(lower(), upper());
  const away = lower({ start: free(500, 0), end: free(500, 200) });
  const states = [away, lower()].map((line) => {
    document.put(line);
    scene.refresh(['lower']);
    return jumps(scene, 'upper');
  });

  expect(states).toEqual([false, true]);
});

it('OBJ-04 AK1: with one of many lines taken away should run straight, and jump once it is back', () => {
  const others = [1, 2, 3, 4, 5, 6].map((index) => {
    const ends = { start: free(0, 1000 * index), end: free(200, 1000 * index) };
    return looseObject(`other-${String(index)}`, 'connector', { ...plain, ...ends });
  });
  const { scene, document } = sceneOf(lower(), upper(), ...others);
  const drawn = scene.layers.map(({ object }) => jumps(scene, object.id));
  const away = lower({ start: free(500, 0), end: free(500, 200) });
  const states = [away, lower()].map((line) => {
    document.put(line);
    scene.refresh(['lower']);
    return jumps(scene, 'upper');
  });

  expect(drawn.filter(Boolean)).toHaveLength(1);
  expect(states).toEqual([false, true]);
});

it('OBJ-04 AK1: with only the frames of two lines changing places should let the other line jump', () => {
  const size = { width: 1000, height: 1000 };
  const { scene, document } = sceneOf(
    looseObject('below', 'frame', { ...size, order: 'V1' }),
    looseObject('above', 'frame', { ...size, order: 'V2' }),
    lower({ parent: 'below' }),
    upper({ parent: 'above' }),
  );
  const before = bothJump(scene);

  document.put(looseObject('below', 'frame', { ...size, order: 'V3' }));
  scene.refresh(['below']);

  expect([before, bothJump(scene)]).toEqual([
    [false, true],
    [true, false],
  ]);
});

it('OBJ-04 AK1: with the lower line brought to the front should let it jump instead', () => {
  const { scene, document } = sceneOf(lower(), upper());
  const before = bothJump(scene);

  document.put(lower({ order: 'V3' }));
  scene.refresh(['lower']);

  expect([before, bothJump(scene)]).toEqual([
    [false, true],
    [true, false],
  ]);
});

it('Q-01: with a change far away should keep the drawing of a line with a bow', () => {
  const { scene, document } = sceneOf(lower(), upper(), testObject('n', 'note', { x: 5000 }));
  const before = pathOf(scene, 'upper');

  document.put(testObject('n', 'note', { x: 6000 }));
  scene.refresh(['n']);

  expect(pathOf(scene, 'upper')).toBe(before);
});

it('OBJ-04 AK1: with the lower line on its way should not jump where it was', () => {
  const { scene } = sceneOf(lower(), upper());

  const [line] = scene.groupAmong(entryOf(scene, 'upper'), (id) => id !== 'lower').items;

  expect(line).toHaveProperty('path', [
    ['M', 0, 100],
    ['L', 200, 100],
  ]);
  expect(jumps(scene, 'upper')).toBe(true);
});

it('OBJ-04 AK1: with the upper line on its way should jump where it is now', () => {
  const { scene } = sceneOf(lower(), upper({ start: free(0, 400), end: free(200, 400) }));
  const shiftOf = (id: string) => ({ x: 0, y: id === 'upper' ? -300 : 0 });

  const [group] = scene.shiftedGroupsOf([entryOf(scene, 'upper')], shiftOf);

  expect(group?.items[0]).toHaveProperty(['path', 1], ['L', 91, 100]);
});

it('OBJ-04 AK1: with avoiding switched off should run through what lies between', () => {
  const at = (object: string) => ({ object, anchor: null, x: 0, y: 0 });
  const line = { route: 'elbow', start: at('a'), end: at('b'), avoidsObjects: false };
  const { scene } = sceneOf(
    testObject('a', 'note'),
    testObject('b', 'note', { x: 800 }),
    testObject('d', 'note', { x: 400, y: 20 }),
    looseObject('c', 'connector', line),
  );

  expect(scene.get('c')?.way).toEqual([
    ['M', 200, 100],
    ['L', 800, 100],
  ]);
});

it('OBJ-04 AK1: with a line at the lower side of a person should begin below their name', () => {
  const start = { object: 'p', anchor: { x: 0.5, y: 1 }, x: 0, y: 0 };
  const { scene } = sceneOf(
    looseObject('p', 'person_figure', {}),
    looseObject('c', 'connector', { route: 'straight', start, end: free(36, 400) }),
  );

  expect(scene.get('c')?.way[0]).toEqual(['M', 36, 100]);
});

it.each([
  [20, true],
  [21, false],
])('OBJ-04 AK1: with %i lines to cross should jump: %s', (count, isJumping) => {
  const below = Array.from({ length: count }, (_, index) => {
    const x = 100 + 100 * index;
    const ends = { start: free(x, 0), end: free(x, 200), order: 'V1' };
    return looseObject(`lower-${String(index)}`, 'connector', { ...plain, ...ends });
  });

  const { scene } = sceneOf(...below, upper({ end: free(3000, 100) }));

  expect(jumps(scene, 'upper')).toBe(isJumping);
});
