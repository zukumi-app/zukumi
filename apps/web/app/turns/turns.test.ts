import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { nextTurn, shuffleRest, skipTurn, turnOf } from './turns';

const person = (id: string): PersonRef => ({ id, name: id, color: 'ocean', label: null });
const people = ['mira', 'pia', 'tom', 'zoe'].map(person);
const reversed = <T>(items: readonly T[]): T[] => items.toReversed();

it('WRK-10 AK3: with somebody after the current person should name both', () => {
  const turn = turnOf({ people, position: 1 });

  expect(turn).toMatchObject({ now: { id: 'pia' }, next: { id: 'tom' }, number: 2, count: 4 });
});

it('WRK-10 AK3: with the last person should name nobody after them', () => {
  expect(turnOf({ people, position: 3 })?.next).toBeNull();
});

it('WRK-10 AK3: with a person who left the list should show nothing', () => {
  expect(turnOf({ people, position: 4 })).toBeNull();
});

it('WRK-10 AK3: with going on should move to the next person', () => {
  expect(nextTurn({ people, position: 0 })?.position).toBe(1);
});

it('WRK-10 AK3: with going on after the last person should have no next turn', () => {
  expect(nextTurn({ people, position: 3 })).toBeNull();
});

it('WRK-10 AK3: with a person skipped should give them another turn at the end', () => {
  const turns = skipTurn({ people, position: 1 });

  expect(turns).toEqual({ people: ['mira', 'tom', 'zoe', 'pia'], position: 1 });
});

it('WRK-10 AK3: with only the last person left should skip nobody', () => {
  expect(skipTurn({ people, position: 3 })).toBeNull();
});

it('WRK-10 AK3: with a shuffle should leave everybody alone who had a turn', () => {
  const turns = shuffleRest({ people, position: 0 }, reversed);

  expect(turns).toEqual({ people: ['mira', 'zoe', 'tom', 'pia'], position: 0 });
});

it('WRK-10 AK3: with only one person to follow should have nothing to shuffle', () => {
  expect(shuffleRest({ people, position: 2 }, reversed)).toBeNull();
});
