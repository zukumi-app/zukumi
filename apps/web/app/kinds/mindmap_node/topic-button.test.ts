import { expect, it } from 'vitest';
import { placeTopicButton } from './topic-button';

const topic = { x: 300, y: 200, width: 100, height: 44 };
const canvas = { width: 1000, height: 600 };

it.each([
  ['right', 436],
  ['left', 240],
] as const)(
  'OBJ-11 AK3: with room on the %s should stand beyond the connection point there',
  (side, x) => {
    expect(placeTopicButton(topic, side, { size: 24, canvas, obstacles: [] })).toEqual({
      x,
      y: 210,
    });
  },
);

it('OBJ-11 AK3: with a topic there already should stand between both, below the connection point', () => {
  const child = { x: 464, y: 200, width: 100, height: 44 };

  expect(placeTopicButton(topic, 'right', { size: 24, canvas, obstacles: [child] })).toEqual({
    x: 408,
    y: 242,
  });
});

it('OBJ-11 AK3: with no room on the canvas should not be there', () => {
  expect(
    placeTopicButton(topic, 'right', {
      size: 24,
      canvas: { width: 410, height: 600 },
      obstacles: [],
    }),
  ).toBeNull();
});
