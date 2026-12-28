import { expect, it } from 'vitest';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const ends = {
  start: { object: 'a', anchor: null, x: 200, y: 100 },
  end: { object: 'b', anchor: null, x: 600, y: 100 },
};

function sceneOf(document: TestDocument): Scene {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(document);
  return scene;
}

/** A scene that has been looked at before a note moved and a connector came. */
function moved(): { document: TestDocument; scene: Scene } {
  const document = new TestDocument(
    testObject('a', 'note', { order: 'V00001' }),
    testObject('b', 'note', { x: 600, order: 'V00002' }),
    testObject('c', 'connector', { route: 'straight', ...ends, order: 'V00003' }),
  );
  const scene = sceneOf(document);
  // Whoever has asked before must not get the old answer again.
  expect(scene.layers).toHaveLength(3);
  document.put(testObject('a', 'note', { x: 50, y: 900, order: 'V00009' }));
  document.put(testObject('d', 'connector', { route: 'straight', ...ends, order: 'V00004' }));
  scene.refreshLater(['a', 'd']);
  return { document, scene };
}

it('Q-02: with nobody looking at a large change should wait, and rise so that a picture follows', () => {
  const { scene } = moved();
  const before = scene.revision;

  scene.refreshLater(['b']);

  expect(scene.isBehind).toBe(true);
  expect(scene.revision).toBeGreaterThan(before);
});

it.each<[string, (scene: Scene) => unknown, unknown]>([
  ['an object', (scene) => scene.get('a')?.rect.y, 900],
  ['the layers', (scene) => scene.layers.map(({ object }) => object.id), ['b', 'c', 'd', 'a']],
  [
    'the connectors at an object',
    (scene) => scene.connectorsAt(new Set(['b'])).map(({ object }) => object.id),
    ['c', 'd'],
  ],
  ['what lies at a place', (scene) => scene.objectAt({ x: 60, y: 950 }, 0)?.object.id, 'a'],
  [
    'everything in an area',
    (scene) =>
      scene
        .within({ x: 60, y: 1050, width: 10, height: 10 })
        .some(({ object }) => object.id === 'a'),
    true,
  ],
])('ZFL-15 AK1: with somebody asking for %s should answer as of now', (...[, ask, expected]) => {
  const { scene } = moved();

  expect(ask(scene)).toEqual(expected);
  expect(scene.isBehind).toBe(false);
});

it('with another change in between should end up like a scene that took in each at once', () => {
  const { document, scene } = moved();

  document.remove('b');
  scene.refresh(['b']);

  const placesIn = (each: Scene): unknown[] =>
    each.layers.map(({ object, rect }) => [object.id, rect]);
  expect(placesIn(scene)).toEqual(placesIn(sceneOf(document)));
});

it('with another document loaded should forget what waits', () => {
  const { scene } = moved();

  scene.load(new TestDocument(testObject('e', 'note')));

  expect(scene.isBehind).toBe(false);
  expect(scene.layers.map(({ object }) => object.id)).toEqual(['e']);
});
