import { expect, it } from 'vitest';
import { isEntryOf, readListPlace, withListPlace } from './list-place';

const place = { pages: 3, top: 240.5, neighbour: { board: 'tools', top: 12.5 } };

it('BRD-10 AK4: with a place kept in the history should find it again beside what was there', () => {
  const state = withListPlace({ current: '/?sort=name', position: 4 }, place);

  expect(state).toEqual({ current: '/?sort=name', position: 4, listPlace: place });
  expect(readListPlace(state)).toEqual(place);
});

it.each([
  ['nothing', null],
  ['no place', { current: '/' }],
  ['a place taken out', withListPlace({ listPlace: place }, null)],
  ['no pages', { listPlace: { ...place, pages: 0 } }],
  ['far too many pages', { listPlace: { ...place, pages: 1e9 } }],
])('BRD-10 AK4: with %s in the history should begin with the first page', (_, state) => {
  expect(readListPlace(state)).toBeNull();
});

it('BRD-10 AK4: with the history already at another entry should leave its place alone', () => {
  expect(isEntryOf({ current: '/?sort=name' }, '/?sort=name')).toBe(true);
  expect(isEntryOf({ current: '/boards/tools' }, '/?sort=name')).toBe(false);
  expect(isEntryOf(null, '/')).toBe(false);
});
