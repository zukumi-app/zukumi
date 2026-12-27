import { describe, expect, it } from 'vitest';
import { Hand } from './hand.ts';

describe('hand', () => {
  it('ZFL-05 AK1: with a carried object should show it at the pointer at once', () => {
    const hand = new Hand();
    hand.lift(['a']);

    hand.carry({ x: 300, y: -20 });

    expect(hand.held).toEqual({
      objects: new Set(['a']),
      offset: { x: 300, y: -20 },
      copies: false,
      isPushed: false,
    });
  });

  it('ZFL-05 AK1: with objects let go should hold nothing any more', () => {
    const hand = new Hand();
    hand.lift(['a']);
    hand.carry({ x: 300, y: -20 });

    hand.release();

    expect(hand.held).toBeNull();
    expect(hand.offset).toEqual({ x: 0, y: 0 });
  });

  it('with something else taken should begin where it lies', () => {
    const hand = new Hand();
    hand.lift(['a']);
    hand.carry({ x: 300, y: -20 });

    hand.lift(['b']);

    expect(hand.held).toEqual({
      objects: new Set(['b']),
      offset: { x: 0, y: 0 },
      copies: false,
      isPushed: false,
    });
  });

  it('OBJ-14 AK9: with copies in the hand should not hold the objects themselves', () => {
    const hand = new Hand();
    hand.lift(['a']);

    hand.carry({ x: 10, y: 0 }, true);

    expect(hand.holds('a')).toBe(false);
    expect(hand.held?.copies).toBe(true);
  });
});
