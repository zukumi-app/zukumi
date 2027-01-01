import type { Right } from '@zukumi/model';
import type { AccessList, BoardSharing, PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { candidatesFrom } from './facilitators';

const person = (name: string): PersonRef => ({ id: name, name, color: 'berry', label: null });
const entry = (name: string, right: Right): AccessList['entries'][number] => ({
  person: person(name),
  right,
  source: 'board_entry',
  entry: right,
  canReturn: true,
  staysWithoutEntry: false,
  linkRight: null,
});
const access = (memberDefault: Right | null, ...entries: AccessList['entries']): AccessList => ({
  memberDefault,
  memberCount: 0,
  entries,
});
const sharing = (...names: string[]): BoardSharing => ({
  links: [],
  people: names.map((name) => ({
    person: person(name),
    right: 'edit',
    link: 'link',
    withoutLink: 'none',
  })),
  limits: { right: 'edit', days: 30 },
});
const namesOf = (people: readonly PersonRef[]) => people.map(({ name }) => name);

it('WRK-01 AK1: with people of all rights should offer to name only those who may edit', () => {
  const list = access(null, entry('Jonas', 'edit'), entry('Aylin', 'full'), entry('Emil', 'view'));

  expect(namesOf(candidatesFrom(list, sharing(), { present: [], named: [] }, 'en'))).toEqual([
    'Jonas',
  ]);
});

it('WRK-01 AK1: with a guest who came through a link should offer to name them', () => {
  const list = access(null, entry('Jonas', 'edit'));

  expect(namesOf(candidatesFrom(list, sharing('Bo'), { present: [], named: [] }, 'en'))).toEqual([
    'Bo',
    'Jonas',
  ]);
});

it('WRK-01 AK1: with somebody who has an entry and a link should offer them once', () => {
  const list = access(null, entry('Jonas', 'edit'));

  expect(namesOf(candidatesFrom(list, sharing('Jonas'), { present: [], named: [] }, 'en'))).toEqual(
    ['Jonas'],
  );
});

it.each<[string, Right | null, string[]]>([
  ['may edit', 'edit', ['Mira']],
  ['may only view', 'view', []],
  ['may do everything', 'full', []],
])(
  'WRK-01 AK1: with members of a team who %s should offer those who are here',
  (_case, right, names) => {
    const list = access(right, entry('Emil', 'view'));
    const present = [person('Mira'), person('Emil')];

    expect(namesOf(candidatesFrom(list, sharing(), { present, named: [] }, 'en'))).toEqual(names);
  },
);

it('WRK-01 AK1: with somebody named before who is not here should still show them', () => {
  const named = [person('Mira')];

  const candidates = candidatesFrom(access('edit'), sharing(), { present: [], named }, 'en');

  expect(namesOf(candidates)).toEqual(['Mira']);
});

it('WRK-01 AK1: with somebody whose name is no longer kept should still show them, before the others', () => {
  const former: PersonRef = { ...person('former'), name: null, label: 'former_guest' };

  const people = candidatesFrom(
    access(null, entry('Jonas', 'edit')),
    sharing('Aylin'),
    { present: [], named: [former] },
    'en',
  );

  expect(namesOf(people)).toEqual([null, 'Aylin', 'Jonas']);
});
