import { describe, expect, it } from 'vitest';
import { boundsOf } from '../geometry.ts';
import type { DrawItem, Matrix } from '../kinds/draw-item.ts';
import { raisedSheet, type SheetShadow } from './raised-sheet.ts';

const upright: Matrix = [1, 0, 0, 1, 0, 0];
const sheet = { type: 'paper', width: 200, height: 200, scale: 1, color: 'note-straw' } as const;

function strengthAt({ rect, columns, rows, strengths }: SheetShadow, x: number, y: number): number {
  const column = Math.floor(((x - rect.x) / rect.width) * columns);
  const row = Math.floor(((y - rect.y) / rect.height) * rows);
  return strengths[row * columns + column] ?? 0;
}

describe('sheet', () => {
  it('NOT-14 AK5: with a raised note should lift its lower corners and keep the upper ones', () => {
    const { outline } = raisedSheet('a', upright, sheet);

    const box = boundsOf(outline);
    expect(box).toMatchObject({ x: 0, y: 0, width: 200 });
    expect(outline).toContainEqual(['L', 200, expect.any(Number)]);
    const right = outline.flatMap(([kind, ...numbers]) => (kind === 'Q' ? [numbers] : []))[1]?.[1];
    expect(right).toBeLessThan(200);
  });

  it('NOT-14 AK5: with a raised note should be darker in its hollow than at the lower edge', () => {
    const { light } = raisedSheet('a', upright, sheet);

    const factors = light.map(({ factor }) => factor);
    expect(light.map(({ at }) => at)).toEqual([...light.map(({ at }) => at)].sort((a, b) => a - b));
    expect(Math.min(...factors)).toBeLessThan(1);
    expect(factors.at(-1)).toBeGreaterThan(1);
  });

  it('NOT-14 AK5: with the same note twice should bend it in the same way', () => {
    expect(raisedSheet('a', upright, sheet)).toEqual(raisedSheet('a', upright, sheet));
  });
});

describe('shadow', () => {
  it('NOT-14 AK5, AK2: with a raised note should throw a shadow below it and none above', () => {
    const { shadow } = raisedSheet('a', upright, sheet);

    const below = Math.max(strengthAt(shadow, 20, 205), strengthAt(shadow, 180, 205));
    expect(below).toBeGreaterThan(0.2);
    expect(strengthAt(shadow, 100, -5)).toBeLessThan(0.01);
  });

  it('NOT-14 AK5: with a note upside down should still throw the shadow down', () => {
    const turned: Matrix = [-1, 0, 0, -1, 200, 200];

    const { shadow } = raisedSheet('a', turned, sheet);

    // Its lower edge is at the top now, so the shadow falls onto the note itself.
    const [inside, outside] = [strengthAt(shadow, 20, 190), strengthAt(shadow, 20, 225)];
    expect(inside).toBeGreaterThan(outside);
  });
});

it('NOT-14 AK5: with a larger note should enlarge its shadow with it', () => {
  const large = { ...sheet, width: 400, height: 400, scale: 2 } satisfies DrawItem;

  const [small, big] = [raisedSheet('a', upright, sheet), raisedSheet('a', upright, large)];

  expect(big.shadow.rect.width).toBeCloseTo(2 * small.shadow.rect.width);
  expect(big.shadow.columns).toBe(small.shadow.columns);
});
