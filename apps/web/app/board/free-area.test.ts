import { expect, it } from 'vitest';
import { areaBeside } from './free-area';

const canvas = { width: 1200, height: 700 };

it.each([
  ['no panel', null, { x: 0, width: 1200 }],
  ['a closed panel', { x: 0, y: 0, width: 0, height: 0 }, { x: 0, width: 1200 }],
  ['a panel on the right', { x: 840, y: 12, width: 348, height: 500 }, { x: 0, width: 840 }],
  ['a panel on the left', { x: 12, y: 12, width: 348, height: 500 }, { x: 360, width: 840 }],
])('with %s should leave the rest of the canvas', (_case, panel, free) => {
  expect(areaBeside(canvas, panel)).toEqual({ y: 0, height: 700, ...free });
});

it('with a narrow page should keep the whole width', () => {
  const sheet = { x: 12, y: 400, width: 366, height: 300 };

  expect(areaBeside({ width: 390, height: 700 }, sheet)).toMatchObject({ x: 0, width: 390 });
});
