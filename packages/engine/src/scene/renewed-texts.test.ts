import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { TextMeasure } from '../text/index.ts';
import { Scene } from './scene.ts';
import { range } from '../range.ts';

const narrow = { measure: testMeasure, splitWord: () => [] };
/** Lines break earlier with this one. */
const measure: TextMeasure = {
  ...testMeasure,
  width: (...run) => 2 * testMeasure.width(...run),
};
const wide = { ...narrow, measure };
const everywhere = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };
const words = 'eins zwei drei vier';

function sceneOf(objects: readonly BoardObject[], tools = narrow): Scene {
  const scene = new Scene(() => undefined);
  scene.setTextTools(tools);
  scene.load(new TestDocument(...objects));
  return scene;
}

/** Free texts side by side, whose height follows from where their lines break. */
const textsInARow = (count: number): BoardObject[] =>
  range(count).map((index) =>
    testObject(`t${String(index)}`, 'text', { x: index * 200, width: 100, fontSize: 20 }, words),
  );
const heightOf = (scene: Scene, id: string): number => scene.get(id)?.rect.height ?? 0;

it('Q-02: with little time should begin with visible texts and leave the rest for later', () => {
  const texts = textsInARow(300);
  const scene = sceneOf(texts);
  const before = heightOf(scene, 't0');
  const last = scene.get('t299')?.rect ?? everywhere;
  scene.replaceTextTools(wide);

  const isLeft = scene.renewTexts(0, last);

  expect(isLeft).toBe(true);
  expect(heightOf(scene, 't299')).toBeGreaterThan(before);
  expect(texts.filter(({ id }) => heightOf(scene, id) === before)).toHaveLength(200);
});

it('Q-02: with several turns should end up like a scene that began with these tools', () => {
  const texts = textsInARow(300);
  const scene = sceneOf(texts);
  scene.replaceTextTools(wide);

  const left = [1, 2, 3].map(() => scene.renewTexts(0, everywhere));

  const fresh = sceneOf(texts, wide);
  expect(left).toEqual([true, true, false]);
  expect(texts.map(({ id }) => heightOf(scene, id))).toEqual(
    texts.map(({ id }) => heightOf(fresh, id)),
  );
});

it('with a text that was to be seen should never take it away', () => {
  const scene = sceneOf([testObject('a', 'note', {}, words)]);
  for (const entry of scene.layers) scene.layOut(entry);
  scene.replaceTextTools(wide);

  scene.renewTexts(0, everywhere);

  const items = scene.layers.flatMap((entry) => scene.groupOf(entry).items);
  expect(items.map(({ type }) => type)).toEqual(['paper', 'text']);
});

it('OBJ-04 AK22: with a connector should lay out its text anew as well', () => {
  const free = (x: number) => ({ object: null, anchor: null, x, y: 0 });
  const connector = testObject('c', 'connector', { start: free(0), end: free(900) }, words);
  const scene = sceneOf([connector]);
  const widths = (): number[] =>
    scene.layers.flatMap((entry) => scene.captionsOf(entry)).map(({ box }) => box.width);
  const before = widths();
  scene.replaceTextTools(wide);

  scene.renewTexts(0, everywhere);

  expect(before).toHaveLength(1);
  expect(widths()).not.toEqual(before);
});

it('Q-02: with only some texts affected should leave all others as they are', () => {
  const scene = sceneOf(textsInARow(2));
  const [first, second] = [scene.get('t0'), scene.get('t1')];
  scene.replaceTextTools(wide, ({ id }) => id === 't1');

  scene.renewTexts(Infinity, everywhere);

  expect(scene.get('t0')).toBe(first);
  expect(scene.get('t1')).not.toBe(second);
});
