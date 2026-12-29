import { kinds, type ObjectOf, type PadProps } from '@zukumi/model';
import { expect, it } from 'vitest';
import { nothingLaidOut, testObject } from '../test-support.ts';
import { padView } from './pad.ts';

const padOf = (props: Partial<PadProps> = {}): ObjectOf<'pad'> => testObject('p', 'pad', props);

function pathsOf(props: Partial<PadProps> = {}, expanded = false) {
  const context = { way: [], text: () => null, expanded, sizeOf: nothingLaidOut, height: 0 };
  return padView
    .draw(padOf(props), context)
    .flatMap((item) => (item.type === 'path' ? [item] : []));
}

/** The papers in the colour of the pad, from the whole block to the folded corner. */
function papersOf(props: Partial<PadProps> = {}, expanded = false) {
  return pathsOf({ color: 'mint', ...props }, expanded)
    .filter(({ fill }) => fill === 'note-mint')
    .map(({ path }) => {
      const points = path.flatMap(([, ...numbers]) => numbers);
      const across = points.filter((...[, index]) => index % 2 === 0);
      const down = points.filter((...[, index]) => index % 2 === 1);
      const [x, y] = [Math.min(...across), Math.min(...down)];
      return { x, y, width: Math.max(...across) - x, height: Math.max(...down) - y };
    });
}

it.each([
  { format: 'normal', scale: 1 },
  { format: 'wide', scale: 1 },
  { format: 'normal', scale: 1.4 },
] as const)('NOT-09: with the format $format at $scale should fill its size', (props) => {
  const { width, height } = kinds.pad.size(padOf(props).props);

  const [block] = papersOf(props);

  expect(block?.x).toBe(0);
  expect(block?.y).toBe(0);
  expect(block?.width).toBeCloseTo(width, 9);
  expect(block?.height).toBeCloseTo(Number(height), 9);
});

it('NOT-09: with a pad should show the sheet below the top one in the gap of the corner', () => {
  const fills = pathsOf({ color: 'mint' }).map(({ fill }) => fill);

  expect(fills.indexOf('note-back-mint')).toBeGreaterThan(fills.indexOf('note-mint'));
  expect(fills.indexOf('note-back-mint')).toBeLessThan(fills.lastIndexOf('note-mint'));
});

it('NOT-09 AK1: with the pointer on it should lift the corner and stay as large', () => {
  const [resting, lifted] = [papersOf(), papersOf({}, true)];

  expect(lifted.at(-1)?.width).toBeGreaterThan((resting.at(-1)?.width ?? Infinity) + 20);
  expect(lifted[0]).toEqual(resting[0]);
});
