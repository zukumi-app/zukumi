import type { PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { usePeopleSearch } from './use-people-search';

const person = (name: string): PersonRef => ({ id: name, name, color: 'ocean', label: null });
const here = ['Mira Sandhoff', 'Tom Ahrens', 'Ayla Berg'].map(person);
const away = ['Zoe Ahrens', 'Ben Ünal'].map(person);

beforeEach(() => {
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useFormats', () => shallowRef('en'));
  return () => {
    vi.unstubAllGlobals();
  };
});

const search = () =>
  usePeopleSearch(
    () => ({ here, away }),
    () => 'Mira Sandhoff',
  );
const namesIn = (people: readonly PersonRef[]) => people.map(({ name }) => name);

it('OBJ-09 AK6: with nothing typed should list everybody by name, the own person first', () => {
  const { found, count, isAsked } = search();

  expect(namesIn(found.value.here)).toEqual(['Mira Sandhoff', 'Ayla Berg', 'Tom Ahrens']);
  expect(namesIn(found.value.away)).toEqual(['Ben Ünal', 'Zoe Ahrens']);
  expect([count.value, isAsked.value]).toEqual([5, false]);
});

it.each([
  ['the beginning of a first name', 'to', ['Tom Ahrens']],
  ['the beginning of a last name', 'ahr', ['Tom Ahrens', 'Zoe Ahrens']],
  ['a letter without its accent', 'un', ['Ben Ünal']],
  ['spaces around it', ' zoe ', ['Zoe Ahrens']],
  ['letters nobody has', 'x', []],
])('OBJ-09 AK6: with %s typed should find who fits', (_, typed, expected) => {
  const { query, found, count } = search();

  query.value = typed;

  expect(namesIn([...found.value.here, ...found.value.away])).toEqual(expected);
  expect(count.value).toBe(expected.length);
});

it('OBJ-09 AK6: with people here and away should prepare the question only once', () => {
  const normalize = vi.spyOn(String.prototype, 'normalize');
  const { query, count } = search();

  query.value = 'ahr';
  const found = count.value;
  const prepared = normalize.mock.contexts.filter((text) => text === 'ahr');
  normalize.mockRestore();

  expect(found).toBe(2);
  expect(prepared).toHaveLength(1);
});
