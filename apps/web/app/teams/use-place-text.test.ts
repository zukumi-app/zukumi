import type { Place } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { usePlaceText } from './use-place-text';
import { signedIn, somebody } from '../session/test-support';

vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const person = (id: string, name: string) => ({ id, name, color: 'ocean', label: null }) as const;
const own: Place = { type: 'personal', owner: person('mira', 'Mira') };
const shared: Place = { type: 'personal', owner: person('emil', 'Emil') };
const team = { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' } as const;
const inTeam: Place = { type: 'team', team, project: null };
const inProject: Place = { type: 'team', team, project: { id: 'spring', name: 'Spring' } };

beforeEach(() => {
  signedIn.value = somebody('mira');
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, string | number> = {}) =>
        [key, ...Object.values(values)].join(' '),
  );
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['ZUG-09 AK1', 'the own personal board', own, 'place.personal'],
  ['ZUG-09 AK2', 'a personal board of somebody else', shared, 'place.sharedBy Emil'],
  ['ZUG-07 AK2', 'a board of a team', inTeam, 'Club'],
  ['ZUG-08 AK1', 'a board in a project', inProject, 'place.inProject Club Spring'],
])('%s: with %s should name its place', (_id, _case, place, expected) => {
  expect(usePlaceText().place(place)).toBe(expected);
});

it.each([
  ['the own board open to three others', { place: own, sharedWith: 3 }, 'place.sharedWith 3'],
  ['the own board open to nobody else', { place: own, sharedWith: 0 }, 'place.personal'],
  ['an answer that does not name the number', { place: own }, 'place.personal'],
  ['a board of somebody else', { place: shared, sharedWith: 3 }, 'place.sharedBy Emil'],
])('ZUG-09 AK2: with %s should tell in the list who can open it', (_case, board, expected) => {
  expect(usePlaceText().listed(board)).toBe(expected);
});

it.each([
  ['a personal board', shared, 'Emil'],
  ['a board of a team', inTeam, 'place.team Club'],
])('ZUG-10: with %s should name who can give more access', (_case, place, expected) => {
  expect(usePlaceText().contact(place)).toBe(expected);
});
