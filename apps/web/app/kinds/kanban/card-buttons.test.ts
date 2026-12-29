import type { Point } from '@zukumi/model';
import { expect, it } from 'vitest';
import { placeCardButtons } from './card-buttons';

const isFree = (): boolean => true;
const bounds = { x: 100, y: 50, width: 282, height: 240 };
const canvas = { width: 800, height: 600 };
const columns = [
  { id: 'todo', middle: 144, next: 212 },
  { id: 'done', middle: 420, next: 240 },
];

it('OBJ-10 AK4: with several columns should stand in the middle of each, where its next card begins', () => {
  expect(
    placeCardButtons(columns, bounds, 0.5, { size: 24, canvas, obstacles: [], isFree }),
  ).toEqual([
    { column: 'todo', x: 160, y: 144 },
    { column: 'done', x: 298, y: 158 },
  ]);
});

it('OBJ-10 AK4: with something in the way should leave out what is covered', () => {
  const bar = { x: 290, y: 150, width: 200, height: 48 };

  const buttons = placeCardButtons(columns, bounds, 0.5, {
    size: 24,
    canvas,
    obstacles: [bar],
    isFree,
  });

  expect(buttons.map(({ column }) => column)).toEqual(['todo']);
});

it('OBJ-10 AK4: with columns too narrow for the target should offer nothing', () => {
  expect(
    placeCardButtons(columns, bounds, 0.1, { size: 24, canvas, obstacles: [], isFree }),
  ).toEqual([]);
});

it('OBJ-10 AK4: with another object where the next card begins should leave out that column', () => {
  const room = { size: 24, canvas, obstacles: [], isFree: ({ x }: Point) => x > 200 };

  const buttons = placeCardButtons(columns, bounds, 0.5, room);

  expect(buttons.map(({ column }) => column)).toEqual(['done']);
});
