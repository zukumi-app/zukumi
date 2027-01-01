import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject, inCharge } from '../board/test-support';
import { newId } from '../connection/test-support';
import { meantPeople } from './meant-people';

const person = (id: string, name: string): PersonRef => ({ id, name, color: 'ocean', label: null });
const [ada, ben, cleo] = [
  person(newId(), 'Ada Admin'),
  person(newId(), 'Ben Adler'),
  person(newId(), 'Cleo Berg'),
];
const onBoard = { people: [ada, ben, cleo], assignable: [ada.id, ben.id] };
const nameOf = ({ name }: PersonRef): string => name ?? '';
const meant = (typed: string, objects = [boardObject('note')], present: PersonRef[] = [ada]) =>
  meantPeople(typed, objects, { present, onBoard }, nameOf).map(nameOf);

it.each([
  ['the beginning of a last name', 'adm', ['Ada Admin']],
  ['a beginning two people share', ' AD ', ['Ada Admin', 'Ben Adler']],
  ['a word that is no name', 'Idea', []],
  ['nothing but spaces', '  ', []],
  ['the name of somebody without access', 'Cleo', []],
])('OBJ-09 AK6: with %s typed as a label should offer whom it fits', (_, typed, expected) => {
  expect(meant(typed)).toEqual(expected);
});

it('OBJ-09 AK6: with somebody in charge already should not offer them for a label again', () => {
  expect(meant('ad', [boardObject('note', inCharge(ada.id))])).toEqual(['Ben Adler']);
});

it('OBJ-09 AK6: with only one of two notes taken care of should still offer the person', () => {
  const notes = [boardObject('note', inCharge(ada.id)), boardObject('note')];

  expect(meant('adm', notes)).toEqual(['Ada Admin']);
});

it('OBJ-09 AK6: with a name many share should offer only a few', () => {
  const many = Array.from({ length: 5 }, (_, index) =>
    person(String(index), `Kim ${String(index)}`),
  );

  expect(meant('kim', [boardObject('note')], many)).toEqual(['Kim 0', 'Kim 1', 'Kim 2']);
});
