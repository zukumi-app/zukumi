import { describe, expect, it } from 'vitest';
import { inReadingOrder } from './reading-order.ts';
import type { Rect } from '@zukumi/model';

function placed(
  id: string,
  x: number,
  y: number,
  { height = 100, parent = null }: { height?: number; parent?: string | null } = {},
): { id: string; parent: string | null; rect: Rect } {
  return { id, parent, rect: { x, y, width: 100, height } };
}

function order(...objects: ReturnType<typeof placed>[]): string {
  return inReadingOrder(objects)
    .map(({ id }) => id)
    .join('');
}

describe('reading order', () => {
  it('BAR-01 AK1: with two rows should read each from left to right', () => {
    expect(
      order(placed('d', 200, 200), placed('b', 200, 0), placed('c', 0, 200), placed('a', 0, 0)),
    ).toBe('abcd');
  });

  it('with objects half a height apart should count them as one line', () => {
    expect(order(placed('b', 200, 0), placed('a', 0, 50))).toBe('ab');
  });

  it('with objects further apart should begin a new line', () => {
    expect(order(placed('a', 200, 0), placed('b', 0, 51))).toBe('ab');
  });

  it('with a slope should not pull everything into one line', () => {
    const slope = [placed('c', 0, 80), placed('b', 100, 40), placed('a', 200, 0)];

    expect(order(...slope)).toBe('bac');
  });

  it('BAR-01 AK1: with a frame should read what it holds before going on', () => {
    const frames = [placed('a', 0, 0, { height: 500 }), placed('d', 200, 0, { height: 500 })];
    const held = [placed('c', 0, 300, { parent: 'a' }), placed('b', 0, 100, { parent: 'a' })];

    expect(order(...held, ...frames, placed('e', 200, 200, { parent: 'd' }))).toBe('abcde');
  });

  it('with only the content of a frame in view should read it like everything else', () => {
    expect(order(placed('b', 200, 0, { parent: 'gone' }), placed('a', 0, 0))).toBe('ab');
  });

  it('with objects on top of each other should decide by their ids', () => {
    expect(order(placed('b', 0, 0), placed('a', 0, 0))).toBe('ab');
  });
});
