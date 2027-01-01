import type { PathCommand } from '@zukumi/model';
import { expect, it } from 'vitest';
import { capOf, dashesOf } from './look.ts';

const open: PathCommand[] = [
  ['M', 0, 0],
  ['L', 120, 0],
];

it('OBJ-04 AK5: with dashes and dots should take turns with their gaps between them', () => {
  const dashes = dashesOf(open, { width: 4, style: 'dash_dotted' });

  // Three periods on 120 units.
  const [dash, before, dot, after] = dashes?.pattern ?? [];
  expect([dash, before, dot, after].map((length) => length?.toFixed(1))).toEqual([
    ...['22.4', '6.6', '4.4', '6.6'],
  ]);
  expect(dashes?.offset).toBeCloseTo(11.2);
});

it.each([
  ['solid', 'round'],
  ['dotted', 'round'],
  ['dashed', 'butt'],
  ['dash_dotted', 'butt'],
] as const)('OBJ-04 AK5: with a %s line should end each part %s', (style, cap) => {
  expect(capOf({ style })).toBe(cap);
});
