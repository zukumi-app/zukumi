import { describe, expect, it } from 'vitest';
import { fromTheLeft, withFirstColumnKept } from './columns.ts';
import { directionFor } from './direction.ts';
import { exampleObject } from './example-object.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';

const id = (at: number): string => `00000000-0000-4000-8000-00000000000${String(at)}`;
const column = (width: number): { rank: string; width: number } => ({ rank: 'V00001', width });
const columns = { [`columns/${id(1)}`]: column(200), [`columns/${id(2)}`]: column(300) };
const table = exampleObject('table', 't', { x: 100, ...columns });
const kanban = exampleObject('kanban', 'k', { x: 100, density: 'regular', ...columns });
const note = exampleObject('note', 'n', { x: 100 });

const kept = (object: BoardObject, props: Record<string, unknown>, language: string): unknown => {
  const operation: Operation = { op: 'set', object: object.id, props };
  return withFirstColumnKept([operation], () => object, directionFor(language))[0];
};

it.each([
  ['en', 'ltr'],
  ['ar', 'rtl'],
  ['ar-EG', 'rtl'],
  ['zh-Hans', 'ltr'],
])('with %s should run from the side of its script', (code, direction) => {
  expect(directionFor(code)).toBe(direction);
});

it('with a script from the right should have the first one on the right', () => {
  expect(fromTheLeft([1, 2, 3], 'rtl')).toEqual([3, 2, 1]);
  expect(fromTheLeft([1, 2, 3], 'ltr')).toEqual([1, 2, 3]);
});

describe('OBJ-08 AK4: columns that take another width', () => {
  it.each([
    ['one more', table, { [`columns/${id(3)}`]: column(50) }, 50],
    ['one less', table, { [`columns/${id(2)}`]: null }, 400],
    ['a wider one in a kanban board', kanban, { [`columns/${id(1)}`]: column(240) }, 60],
    ['one more in a kanban board', kanban, { [`columns/${id(3)}`]: column(160) }, -76],
  ])('with %s in Arabic should grow to the left', (_name, object, props, x) => {
    expect(kept(object, props, 'ar')).toMatchObject({ props: { ...props, x } });
  });

  it.each([
    ['a language from the left', table, { [`columns/${id(2)}`]: null }, 'en'],
    ['a row', table, { [`rows/${id(4)}`]: { rank: 'V00001', height: 60 } }, 'ar'],
    ['another kind of object', note, { color: 'mint' }, 'ar'],
  ])('with %s should stay where they are', (_name, object, props, language) => {
    expect(kept(object, props, language)).toEqual({ op: 'set', object: object.id, props });
  });
});
