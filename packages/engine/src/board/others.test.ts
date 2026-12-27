import type { PresentPerson } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { TestDocument, testObject } from '../test-support.ts';
import { ForeignMoves } from './others.ts';

function person(moving: PresentPerson['presence']['moving']): PresentPerson {
  return {
    connection: 'c1',
    account: 'p1',
    name: 'Person B',
    color: 'ocean',
    label: null,
    presence: { pointer: null, selection: [], writing: null, moving },
  };
}

function start(): { moves: ForeignMoves; document: TestDocument } {
  const document = new TestDocument(testObject('a', 'note'));
  const moves = new ForeignMoves();
  moves.update([person({ objects: ['a'], dx: 10, dy: 0 })], document, 0);
  return { moves, document };
}

describe('objects others move', () => {
  it('ZFL-05 AK2, NOT-13 AK2: with a new offset should glide there instead of jumping', () => {
    const { moves, document } = start();
    moves.update([person({ objects: ['a'], dx: 110, dy: 0 })], document, 50);

    moves.advance(16, 66);

    const x = moves.shown[0]?.offset.x ?? 0;
    expect(x).toBeGreaterThan(20);
    expect(x).toBeLessThan(110);
  });

  it('ZFL-05 AK2: with the hand opened should stay until the new position arrives', () => {
    const { moves, document } = start();
    moves.update([person(null)], document, 100);

    moves.advance(16, 600);

    expect(moves.shown[0]?.offset).toEqual({ x: 10, y: 0 });
  });

  it('with the new position in the document should not add the offset to it', () => {
    const { moves, document } = start();

    document.put(testObject('a', 'note', { x: 10 }));
    moves.settle(new Set(['a']), document);

    expect(moves.covers('a')).toBe(false);
  });

  it('OBJ-05 AK1: with a frame being moved should move what it holds as well', () => {
    const document = new TestDocument(
      testObject('frame', 'frame'),
      testObject('held', 'note', { parent: 'frame' }),
    );
    const moves = new ForeignMoves();

    moves.update([person({ objects: ['frame'], dx: 10, dy: 0 })], document, 0);

    expect(moves.covers('held')).toBe(true);
  });

  it('with another change to a moving object should go on moving it', () => {
    const { moves, document } = start();

    document.put(testObject('a', 'note', { color: 'mint' }));
    moves.settle(new Set(['a']), document);

    expect(moves.covers('a')).toBe(true);
  });

  it('with no new position after a second should give the object back', () => {
    const { moves, document } = start();
    moves.update([person(null)], document, 100);

    moves.advance(16, 1101);

    expect(moves.isEmpty).toBe(true);
  });

  it('BAR-07 AK2: with reduced motion should not glide', () => {
    const { moves, document } = start();
    moves.reducedMotion = true;
    moves.update([person({ objects: ['a'], dx: 110, dy: 0 })], document, 50);

    moves.advance(16, 66);

    expect(moves.shown[0]?.offset).toEqual({ x: 110, y: 0 });
  });
});
