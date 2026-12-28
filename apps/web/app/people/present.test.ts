import type { PresentPerson } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { figuresInHeader, ownFirst, presentPersons } from './present';

const tab = (connection: string, account: string): PresentPerson => ({
  connection,
  account,
  name: account,
  color: 'ocean',
  label: null,
  presence: { pointer: null, selection: [], writing: null, moving: null },
});

it('ZUS-02 AK1: with several tabs of a person should list them once and leave out the own ones', () => {
  const persons = presentPersons([tab('1', 'jonas'), tab('2', 'jonas'), tab('3', 'mira')], 'mira');

  expect(persons).toEqual([{ id: 'jonas', name: 'jonas', color: 'ocean', label: null }]);
});

it.each([
  ['eight people and room for all', 8, 400, 8],
  ['nine people', 9, 400, 7],
  ['100 people', 100, 400, 7],
  ['eight people in a narrow header', 8, 120, 3],
  ['nine people in a header with room for some', 9, 180, 5],
  ['two people without any room', 2, 0, 1],
  ['nobody else', 1, 0, 1],
])('WRK-09 AK9: with %s should show as many figures as fit', (_, total, width, expected) => {
  expect(figuresInHeader(total, width)).toBe(expected);
});

it('WRK-09 AK9: with people in any order should put the own person first and all others by name', () => {
  const people = ['tom', 'mira', 'aylin', 'zoe'].map((id): PersonRef => ({
    id,
    name: id,
    color: 'ocean',
    label: null,
  }));

  const ordered = ownFirst(people, 'mira', ({ name }) => name ?? '', 'en');

  expect(ordered.map(({ id }) => id)).toEqual(['mira', 'aylin', 'tom', 'zoe']);
});
