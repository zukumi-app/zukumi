import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';

const densities = ['compact', 'regular'] as const;

/** Its texts as they are drawn, and how large it is with them. */
function lookOf(object: BoardObject) {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(object));
  const entry = scene.get('a');
  if (entry === undefined) throw new Error('The object is missing');
  scene.layOut(entry);
  const letters = scene
    .groupOf(entry)
    .items.flatMap((item) => (item.type === 'text' ? [item.text.layout.fontSize] : []));
  return { fontSize: Math.max(...letters), width: entry.box.width, height: entry.box.height };
}

it('OBJ-09: with a compact card should keep the look it has had', () => {
  const [compact, regular] = densities.map((density) =>
    lookOf(testObject('a', 'card', { density, width: 240 }, 'Leim')),
  );

  expect(compact).toEqual({ fontSize: 16, width: 240, height: 110 });
  expect(regular?.fontSize).toBe(26);
});

it('OBJ-12: with a compact link should keep the size it has had', () => {
  const [compact, regular] = densities.map((density) =>
    lookOf(testObject('a', 'link_card', { density, title: 'Bauplan' })),
  );

  expect(compact).toMatchObject({ width: 280, height: 88 });
  expect(regular).toMatchObject({ width: 420, height: 128 });
});

it('OBJ-11: with a compact topic should keep the size it has had', () => {
  const [compact, regular] = densities.map((density) =>
    lookOf(testObject('a', 'mindmap_node', { density, width: 40 }, 'Holz')),
  );

  expect(compact).toMatchObject({ width: 72, height: 44 });
  expect(regular?.height).toBe(62);
});

it('OBJ-05: with a compact frame should keep the letters of its title', () => {
  const sizes = densities.map(
    (density) => lookOf(testObject('a', 'frame', { density }, 'Rückblick')).fontSize,
  );

  expect(sizes).toEqual([16, 26]);
});
