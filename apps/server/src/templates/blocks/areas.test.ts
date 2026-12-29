import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { Layout } from '../layout.ts';
import { areas } from './areas.ts';

const place = { x: 0, y: 0, width: 1_000, height: 1_000 };

it('BRD-06 AK2: with an area over two cells should make it as wide as both', () => {
  const layout = new Layout({ top: 'Top', left: 'Left', right: 'Right' });
  const block = areas({
    grid: ['top top', 'left right'],
    fills: { top: 'mint', left: 'sky', right: 'sand' },
  });

  block.draw({ layout, place, frame: randomUUID() });

  expect(layout.objects.map(({ props }) => 'width' in props && props.width)).toEqual([
    ...[1_000, 488, 488],
  ]);
});

it('BRD-06 AK2: with an area that is no rectangle should fail', () => {
  const grid = ['one one', 'one two'];

  expect(() => areas({ grid, fills: { one: 'mint', two: 'sky' } })).toThrow('not a rectangle');
});
