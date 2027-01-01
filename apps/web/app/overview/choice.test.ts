import { expect, it } from 'vitest';
import { layoutFor, readChoice, writeChoice, type BoardChoice } from './choice';

const usual: BoardChoice = { show: 'all', sort: 'visited', text: '' };

it('BRD-10 AK3: with a choice in the address should use it', () => {
  expect(readChoice({ show: 'own', sort: 'name', text: ' plan ' })).toEqual({
    show: 'own',
    sort: 'name',
    text: 'plan',
  });
});

it('BRD-10 AK3: with unknown values in the address should show everything by last visit', () => {
  expect(readChoice({ show: ['own', 'all'], sort: 'size', text: ['a', 'b'] })).toEqual(usual);
});

it('BRD-10 AK2: with a text in the address that the server refuses should shorten it', () => {
  expect(readChoice({ text: 'x'.repeat(300) }).text).toHaveLength(200);
});

it('BRD-10 AK3: with a choice written to the address should read the same again', () => {
  const choice: BoardChoice = { show: 'shared', sort: 'name', text: 'plan' };

  expect(readChoice(writeChoice(choice))).toEqual(choice);
});

it('BRD-10 AK3: with the usual choice should keep the address short', () => {
  expect(Object.values(writeChoice(usual))).toEqual([undefined, undefined, undefined]);
});

it('BRD-10 AK3: with an older address that names the last visit should still understand it', () => {
  expect(readChoice({ sort: 'visited' })).toEqual(usual);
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
