import { expect, it } from 'vitest';
import { closestTo, placesInSteps } from './geometry.ts';

it.each([
  ['almost level', { x: 90, y: 20 }, { x: 90, y: 10 }],
  ['almost upright', { x: 5, y: -70 }, { x: 10, y: -70 }],
  ['falling to the right', { x: 60, y: 50 }, { x: 55, y: 55 }],
  ['rising to the right', { x: 60, y: -50 }, { x: 65, y: -45 }],
  ['rising to the left', { x: -60, y: -50 }, { x: -55, y: -55 }],
  ['at the place where it begins', { x: 10, y: 10 }, { x: 10, y: 10 }],
])(
  'OBJ-04 AK23, OBJ-06 AK5: with a line %s should end on the closest step',
  (...[, to, expected]) => {
    const from = { x: 10, y: 10 };

    expect(closestTo(to, placesInSteps(from, to))).toEqual(expected);
  },
);
