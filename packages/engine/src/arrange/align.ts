import type { Point, Rect } from '@zukumi/model';
import { centerOf } from '../geometry.ts';
import { boundsOf, movesTo, type Move, type Unit } from './units.ts';

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

const places: Readonly<Record<Alignment, (own: Rect, all: Rect) => Partial<Point>>> = {
  left: (_own, all) => ({ x: all.x }),
  center: (own, all) => ({ x: centerOf(all).x - own.width / 2 }),
  right: (own, all) => ({ x: all.x + all.width - own.width }),
  top: (_own, all) => ({ y: all.y }),
  middle: (own, all) => ({ y: centerOf(all).y - own.height / 2 }),
  bottom: (own, all) => ({ y: all.y + all.height - own.height }),
};

/** Lines up edges or middles within the rectangle around all units. */
export function align(units: readonly Unit[], to: Alignment): Move[] {
  if (units.length < 2) return [];
  const all = boundsOf(units);
  return movesTo(units.map((unit) => [unit, places[to](unit.rect, all)]));
}

/** Equal gaps between neighbours. The first and the last unit stay. */
export function distribute(units: readonly Unit[], along: 'x' | 'y'): Move[] {
  const size = along === 'x' ? 'width' : 'height';
  const inOrder = units.toSorted((a, b) => centerOf(a.rect)[along] - centerOf(b.rect)[along]);
  const [first, last] = [inOrder[0], inOrder.at(-1)];
  if (first === undefined || last === undefined || inOrder.length < 3) return [];

  const room = last.rect[along] + last.rect[size] - first.rect[along];
  const filled = inOrder.reduce((sum, { rect }) => sum + rect[size], 0);
  const gap = (room - filled) / (inOrder.length - 1);
  let next = first.rect[along];
  return movesTo(
    inOrder.map((unit) => {
      const place = next;
      next += unit.rect[size] + gap;
      return [unit, { [along]: place }];
    }),
  );
}
