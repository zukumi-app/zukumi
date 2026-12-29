import { expect, it } from 'vitest';
import { isNarrowed, layoutFor, readChoice, writeChoice, type BoardChoice } from './choice';

const usual: BoardChoice = { show: 'all', sort: 'name', text: '' };

it('BRD-10 AK3: with a choice in the address should use it', () => {
  expect(readChoice({ show: 'own', sort: 'visited', text: ' plan ' })).toEqual({
    show: 'own',
    sort: 'visited',
    text: 'plan',
  });
});

it('BRD-10 AK3: with unknown values in the address should show everything by name', () => {
  expect(readChoice({ show: ['own', 'all'], sort: 'size', text: ['a', 'b'] })).toEqual(usual);
});

it('BRD-10 AK2: with a text in the address that the server refuses should shorten it', () => {
  expect(readChoice({ text: 'x'.repeat(300) }).text).toHaveLength(200);
});

it('BRD-10 AK3: with a choice written to the address should read the same again', () => {
  const choice: BoardChoice = { show: 'shared', sort: 'visited', text: 'plan' };

  expect(readChoice(writeChoice(choice))).toEqual(choice);
});

it('BRD-10 AK3: with the usual choice should keep the address short', () => {
  expect(Object.values(writeChoice(usual))).toEqual([undefined, undefined, undefined]);
});

it.each<[string, Partial<BoardChoice>, boolean]>([
  ['the usual choice', {}, false],
  ['another order', { sort: 'visited' }, false],
  ['only favourites', { show: 'favorites' }, true],
  ['a text', { text: 'plan' }, true],
])('BRD-10 AK2: with %s should know whether boards are left out', (_, change, expected) => {
  expect(isNarrowed({ ...usual, ...change })).toBe(expected);
});

it.each([
  ['automatic', false, 'tiles'],
  ['automatic', true, 'list'],
  ['tiles', true, 'tiles'],
  ['list', false, 'list'],
] as const)(
  'BRD-10 AK7: with %s chosen and too many boards being %s should show %s',
  (wanted, isVast, expected) => {
    expect(layoutFor(wanted, isVast)).toBe(expected);
  },
);
