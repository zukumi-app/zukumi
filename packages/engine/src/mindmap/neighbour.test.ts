import type { BoardObject, Id, MindmapNodeProps } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { topicBeside } from './neighbour.ts';

const topic = (
  id: Id,
  branch: Id | null,
  rank = 'V1',
  props: Partial<MindmapNodeProps> = {},
): BoardObject => testObject(id, 'mindmap_node', { branch, rank, side: 'right', ...props }, id);

/** On the right of the root `food` with `cake` and `soup`, then `music`. On the left `guests` with `family`. */
const party = [
  topic('root', null),
  topic('food', 'root', 'V1'),
  topic('music', 'root', 'V2'),
  topic('cake', 'food', 'V1'),
  topic('soup', 'food', 'V2'),
  topic('guests', 'root', 'V1', { side: 'left' }),
  topic('family', 'guests', 'V1', { side: 'left' }),
];
const arrows = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
} as const;

function beside(id: Id, arrow: keyof typeof arrows, objects = party): Id | null | undefined {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(...objects));
  return topicBeside(id, arrows[arrow], scene);
}

it.each([
  ['food', 'left', 'root'],
  ['food', 'right', 'cake'],
  ['food', 'down', 'music'],
  ['music', 'up', 'food'],
  ['cake', 'down', 'soup'],
  ['guests', 'right', 'root'],
  ['guests', 'left', 'family'],
] as const)('OBJ-11 AK4: with %s and the arrow %s should lead to %s', (id, arrow, expected) => {
  expect(beside(id, arrow)).toBe(expected);
});

it.each([
  ['music', 'down'],
  ['music', 'right'],
  ['food', 'up'],
  ['guests', 'down'],
] as const)('OBJ-11 AK4: with %s and nothing in the direction %s should stay', (id, arrow) => {
  expect(beside(id, arrow)).toBeNull();
});

it('OBJ-11 AK4: with a collapsed topic should not lead into what it hides', () => {
  const objects = [topic('root', null), topic('food', 'root', 'V1', { collapsed: true })];

  expect(beside('food', 'right', [...objects, topic('cake', 'food')])).toBeNull();
});

it.each([
  ['the root', 'root', party],
  ['a topic whose branch is gone', 'food', [topic('food', 'gone')]],
  ['a note', 'n', [testObject('n', 'note')]],
])('OBJ-11 AK4: with %s should leave the arrow to moving', (_case, id, objects) => {
  expect(beside(id, 'right', objects)).toBeUndefined();
});
