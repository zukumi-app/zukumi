import type { BoardObject, ConnectorEnd, Id, Point } from '@zukumi/model';
import { expect, it } from 'vitest';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const end = (object: Id, anchor: Point): ConnectorEnd => ({ object, anchor, x: 0, y: 0 });
const arrow = testObject('arrow', 'connector', {
  start: end('target', { x: 1, y: 0.5 }),
  end: end('note', { x: 0, y: 0.5 }),
});
const note = testObject('note', 'note', { x: 2000, y: 0 });

function sceneWith(target: BoardObject, ...others: BoardObject[]): Scene {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(target, note, arrow, ...others));
  scene.route(Infinity);
  return scene;
}

/** How far the arrow begins from the right edge of what is drawn. */
function gapIn(scene: Scene): number {
  const [first] = scene.get('arrow')?.way ?? [];
  const rect = scene.get('target')?.rect;
  if (first?.[0] !== 'M' || rect === undefined) throw new Error('Something is missing.');
  return first[1] - (rect.x + rect.width);
}

it.each([
  ['an empty topic', testObject('target', 'mindmap_node', { width: 184 })],
  ['a topic with one letter', testObject('target', 'mindmap_node', { width: 13 }, 'A')],
  [
    'a topic measured in another font',
    testObject('target', 'mindmap_node', { width: 300 }, 'Leihen'),
  ],
  ['a text', testObject('target', 'text', {}, 'Leihen')],
  ['an empty card', testObject('target', 'card')],
  ['a table', testObject('target', 'table')],
])('OBJ-04: with %s should begin a connector at its drawn edge', (_case, target) => {
  expect(gapIn(sceneWith(target))).toBeCloseTo(0);
});

it('OBJ-04: with an open stack should begin a connector at its drawn edge', () => {
  const stack = testObject('target', 'stack', { fan: 'open' });
  const notes = ['a', 'b', 'c'].map((id) => testObject(id, 'note', { parent: 'target' }));

  expect(gapIn(sceneWith(stack, ...notes))).toBeCloseTo(0);
});

it.each([
  ['a few words', 'Ladder', 40],
  ['more than fits in that size', 'Leihen und zurückbringen '.repeat(8), 14],
])('NOT-04 AK5: with %s should know the font size a note really has', (_case, words, expected) => {
  const limited = testObject('target', 'note', { scale: 2, fontSizeLimit: 40 }, words);

  expect(sceneWith(limited).shownFontSize(limited)).toBe(expected);
});

it.each(['mindmap_node', 'text'] as const)(
  'OBJ-04: with a %s that is being written should keep a connector at its edge',
  (kind) => {
    const scene = sceneWith(testObject('target', kind));

    for (const words of ['Leihen und zurückbringen', '']) {
      scene.setWriting({ object: 'target', field: 'text', content: richText(words) });
      scene.route(Infinity);
      expect(gapIn(scene)).toBeCloseTo(0);
    }
  },
);
