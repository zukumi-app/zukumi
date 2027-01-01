import { beforeEach, expect, it, vi } from 'vitest';
import { signedIn, somebody } from '../session/test-support';
import {
  countTeams,
  hasManyTeams,
  keepRowHeight,
  recallAnyTeam,
  recallManyTeams,
  recallRowHeight,
} from './many-teams';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

function emptyStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => {
      kept.set(key, value);
    },
    removeItem: (key) => {
      kept.delete(key);
    },
  };
}

let storage = emptyStorage();

/** As if the page had been opened anew. */
function openAgain(): void {
  signedIn.value = null;
  signedIn.value = somebody('mira');
}

beforeEach(() => {
  storage = emptyStorage();
  openAgain();
});

it.each([
  [0, false],
  [5, false],
  [6, true],
])('BRD-10 AK1: with %i teams should know whether they are many', (count, isMany) => {
  recallManyTeams(storage);
  const before = hasManyTeams.value;

  countTeams(count, storage);

  expect([before, hasManyTeams.value]).toEqual([null, isMany]);
});

it('BRD-10 AK1: with a sixth team should stay as it is until the page opens again', () => {
  countTeams(5, storage);

  countTeams(6, storage);
  const meanwhile = hasManyTeams.value;
  openAgain();
  recallManyTeams(storage);

  expect([meanwhile, hasManyTeams.value]).toEqual([false, true]);
});

it.each([
  [0, false],
  [1, true],
])('BRD-10 AK1: with %i teams last time should know whether there were any', (count, hadAny) => {
  countTeams(2, storage);

  countTeams(count, storage);

  expect(recallAnyTeam(storage)).toBe(hadAny);
});

it('BRD-10 AK1: with a row of teams measured last time should know its height, otherwise none', () => {
  const before = recallRowHeight(storage);

  keepRowHeight(84, storage);

  expect([before, recallRowHeight(storage)]).toEqual([0, 84]);
});

it('BRD-10 AK1: with few teams again should no longer take many for granted', () => {
  countTeams(6, storage);

  countTeams(5, storage);
  openAgain();
  recallManyTeams(storage);

  expect(hasManyTeams.value).toBeNull();
});
