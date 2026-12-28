import { expect, it } from 'vitest';
import { compareLayer, type BoardObject } from './objects.ts';
import { kinds } from './kinds/index.ts';
import { newObject } from './object-changes.ts';
import { previewObjects } from './preview.ts';
import { alice, boardState, noteObject, richText, testId } from './test-support/factories.ts';

/** Notes next to each other from the given place. */
function row(count: number, x: number, firstId: number): BoardObject[] {
  return Array.from({ length: count }, (_, index) =>
    noteObject(testId(firstId + index), { x: x + index * 210 }),
  );
}

function idsOf(objects: readonly BoardObject[]): string[] {
  return objects.map(({ id }) => id);
}

it('with an empty board should return nothing', () => {
  expect(previewObjects(boardState(), 200)).toEqual([]);
});

it('with a crowded and a sparse area should return the crowded one', () => {
  const sparse = row(2, -50_000, 1);
  const crowded = row(5, 10_000, 100);

  const objects = previewObjects(boardState([...sparse, ...crowded]), 200);

  expect(idsOf(objects)).toEqual(idsOf(crowded));
});

it('with a group across the border of two cells should keep it together', () => {
  const group = row(4, 380, 1);

  expect(previewObjects(boardState(group), 200)).toHaveLength(4);
});

it('with more objects than allowed should return the topmost ones in their order', () => {
  const layers = ['V00002', 'V00000', 'V00001'].map((order, index) =>
    noteObject(testId(index + 1), { order }),
  );

  expect(idsOf(previewObjects(boardState(layers), 2))).toEqual([testId(3), testId(1)]);
});

it('B17: with written notes should return the text without author, state and updates', () => {
  const note = noteObject(testId(1));
  const text = { generation: note.id, content: richText('text'), state: 'AAAA', tail: ['BBBB'] };

  const objects = previewObjects(boardState([{ ...note, texts: { text } }]), 200);

  expect(objects).toMatchObject([{ props: { author: null } }]);
  expect(objects[0]?.texts).toEqual({
    text: { generation: note.id, content: richText('text'), state: '' },
  });
});

it('with free text should return it without an author', () => {
  const props = { x: 0, y: 0, order: 'V00000', ...kinds.text.defaults() };
  const object = newObject({ op: 'create', object: testId(1), kind: 'text', props }, alice, 1);

  const objects = previewObjects(boardState(object === null ? [] : [object]), 200);

  expect(objects.map((each) => each.props)).toEqual([props]);
});

it('with equal keys should order the layers by id', () => {
  const [low, high] = [noteObject(testId(1)), noteObject(testId(2))];

  expect([high, low].toSorted(compareLayer)).toEqual([low, high]);
  expect(compareLayer(low, low)).toBe(0);
});
