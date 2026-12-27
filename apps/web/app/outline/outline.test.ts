import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { outlineOf, stopAfter, stopFor, stopsOf } from './outline';

const frame = (id: string, parent: string | null = null) =>
  boardObject('frame', { parent }, { id });
const note = (id: string, parent: string | null = null) => boardObject('note', { parent }, { id });

it('BAR-02: with frames should list what each of them holds, and the rest last', () => {
  const view = viewOf(note('loose'), frame('ideas'), note('one', 'ideas'), frame('plans'));

  const sections = outlineOf(['loose', 'ideas', 'one', 'plans'], view);

  expect(sections.map(({ frame: holder }) => holder?.id ?? null)).toEqual(['ideas', 'plans', null]);
  expect(stopsOf(sections)).toEqual(['ideas', 'one', 'plans', 'loose']);
});

it('BAR-02: with a frame in a frame should follow it one level below', () => {
  const view = viewOf(
    frame('outer'),
    frame('inner', 'outer'),
    note('in', 'inner'),
    note('out', 'outer'),
  );

  const sections = outlineOf(['outer', 'inner', 'in', 'out'], view);

  expect(sections.map(({ depth }) => depth)).toEqual([1, 2]);
  expect(stopsOf(sections)).toEqual(['outer', 'out', 'inner', 'in']);
});

it('BAR-02: with a card on a kanban board should name what holds it within the same section', () => {
  const kanban = boardObject('kanban', { parent: 'plans' }, { id: 'kanban' });
  const card = boardObject('card', { parent: 'kanban' }, { id: 'card' });

  const [section] = outlineOf(['plans', 'kanban', 'card'], viewOf(frame('plans'), kanban, card));

  expect(section?.entries.map(({ holder }) => holder?.id ?? null)).toEqual([null, 'kanban']);
});

it('with an object that is not on the board yet should leave it out', () => {
  expect(outlineOf(['draft'], viewOf())).toEqual([]);
});

it('BAR-02 AK2: with the entry in focus deleted should go on with the one in its place', () => {
  expect(stopAfter('b', ['a', 'b', 'c'], ['a', 'c'])).toBe('c');
  expect(stopAfter('c', ['a', 'b', 'c'], ['a', 'b'])).toBe('b');
  expect(stopAfter('a', ['a'], [])).toBeNull();
});

it('with the entry in focus moved should stay with it', () => {
  expect(stopAfter('a', ['a', 'b'], ['b', 'a'])).toBe('a');
});

it.each([
  ['ArrowDown', 'c'],
  ['ArrowUp', 'a'],
  ['Home', 'a'],
  ['End', 'd'],
  ['x', null],
])('BAR-04: with %s should lead to %s', (key, expected) => {
  expect(stopFor(key, 'b', ['a', 'b', 'c', 'd'])).toBe(expected);
});

it('BAR-04: with an arrow at the end should stay there', () => {
  expect(stopFor('ArrowDown', 'b', ['a', 'b'])).toBe('b');
});
