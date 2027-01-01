import { planRoom } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { holdOf, isFixed, isTextFixed } from './fixed';
import { canUnlock } from './unlocking';

const object = (props: { locked?: boolean; protected?: boolean }) => boardObject('note', props);

it.each([
  [{}, false, false],
  [{ locked: true }, true, true],
  [{ protected: true }, false, true],
  [{ protected: true }, true, false],
])('ZFL-09 AK2: with %j and the right to protect %s should be fixed: %s', (props, may, fixed) => {
  expect(isFixed(object(props), may)).toBe(fixed);
});

it.each([
  ['table', { locked: true }, false, false],
  ['table', { protected: true }, false, true],
  ['table', { protected: true }, true, false],
  ['table', { locked: true, protected: true }, false, true],
  ['note', { locked: true }, true, true],
  ['kanban', { locked: true }, true, true],
] as const)(
  'OBJ-10: with a %s, %j and the right to protect %s should keep its texts: %s',
  (kind, props, may, fixed) => {
    expect(isTextFixed(boardObject(kind, props), may)).toBe(fixed);
  },
);

it('ZFL-09 AK2: with an object both locked and protected should need full access to unlock it', () => {
  const both = object({ locked: true, protected: true });

  expect(canUnlock(both, false)).toBe(false);
  expect(canUnlock(both, true)).toBe(true);
});

it('WRK-13 AK4: with hidden contents should be fixed for everybody, and nobody can unlock it', () => {
  const veiled = boardObject('frame', { isVeiled: true, locked: true });

  expect(isFixed(veiled, true)).toBe(true);
  expect(canUnlock(veiled, true)).toBe(false);
  expect(holdOf([veiled])).toBe('veiled');
});

it('ZFL-09 AK2: with a selection should tell protected from locked', () => {
  expect(holdOf([object({ protected: true, locked: true })])).toBe('protected');
  expect(holdOf([object({ locked: true })])).toBe('locked');
  expect(holdOf([object({ protected: true }), object({})])).toBeNull();
  expect(holdOf([])).toBeNull();
});

describe('making room beside something protected', () => {
  const placed = (x: number, props: object = {}) =>
    boardObject('shape', { x, y: 0, width: 100, height: 100, ...props });
  const guarded = placed(200, { protected: true });
  const free = placed(400);
  const objects = viewOf(guarded, free);

  function heldFor(mayProtect: boolean): readonly string[] {
    const plan = planRoom({
      objects,
      rectOf: ({ props }) => ({ x: props.x, y: props.y, width: 100, height: 100 }),
      axis: 'x',
      line: 150,
      isFixed: (each) => isFixed(each, mayProtect),
    });
    return [...plan.held];
  }

  it('ZFL-14 AK3: with a person who may not change it should leave it and mark it', () => {
    expect(heldFor(false)).toEqual([guarded.id]);
  });

  it('ZFL-14 AK3: with a person of full access should push it along', () => {
    expect(heldFor(true)).toEqual([]);
  });
});
