import { expect, it } from 'vitest';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { rectanglePath } from '../kinds/paths.ts';
import { createPalette } from '../render/palette.ts';
import { Grounds, regionsOf } from './grounds.ts';

const box = { x: 0, y: 0, width: 100, height: 80 };
const paper = { type: 'paper', width: 100, height: 80, scale: 1, color: 'note-straw' } as const;
const filled = (fill: 'raised' | 'note-mint', opacity = 1): DrawItem => ({
  type: 'path',
  path: rectanglePath(box),
  fill,
  stroke: null,
  opacity,
});

function group(item: DrawItem, x = 0): DrawGroup {
  return {
    object: 'a',
    matrix: [1, 0, 0, 1, x, 0],
    bounds: { ...box, x },
    opacity: 1,
    items: [item],
  };
}

function below(theme: 'light' | 'dark', ...groups: DrawGroup[]) {
  const grounds = new Grounds(createPalette(theme), false);
  for (const each of groups) grounds.add(each);
  return grounds.below({ matrix: [0, 1, -1, 0, 50, 0], bounds: box });
}

it('OBJ-06 AK3: with paper, dark areas and a picture should tell what a marker lies on', () => {
  const picture = {
    type: 'image',
    media: 'photo',
    crop: { x: 0, y: 0, width: 1, height: 1 },
    width: 100,
    height: 80,
  } as const;

  const found = below('dark', group(paper), group(filled('raised')), group(picture));

  expect(found.map(({ isBright }) => isBright)).toEqual([true, false, null]);
});

it('OBJ-06 AK3: with something far away or hardly visible should leave it out', () => {
  expect(below('dark', group(paper, 500), group(filled('note-mint', 0.1)))).toEqual([]);
});

it('OBJ-06 AK3: with a turned marker should place the ground as seen from it', () => {
  const [ground] = below('dark', group(paper, 60));

  // The marker is turned by a quarter, so 10 to the right of it is 10 upwards from its own view.
  expect(ground?.matrix.map((value) => Math.round(value) + 0)).toEqual([0, -1, 1, 0, 0, -10]);
});

it('OBJ-06 AK3: on a light board should remember nothing, because all ground is bright', () => {
  expect(below('light', group(paper))).toEqual([]);
});

it('OBJ-06 AK3: with a dark area on paper should count it as dark, and what paper covers as bright', () => {
  const [first, second, third] = below('dark', group(paper), group(filled('raised')), group(paper));
  if (first === undefined || second === undefined || third === undefined) throw new Error('Lost');

  const bright = regionsOf([first, second], true);
  const dark = regionsOf([second, third], false);

  expect(bright.map(({ inside, outside }) => [inside !== null, outside.length])).toEqual([
    [true, 1],
  ]);
  expect(dark.map(({ inside, outside }) => [inside !== null, outside.length])).toEqual([
    [false, 1],
    [true, 1],
  ]);
});
