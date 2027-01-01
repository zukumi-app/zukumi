import type { Right } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import {
  isFinal,
  isFixed,
  leftByLink,
  listedEntries,
  openRequests,
  personMeant,
  personsMatching,
  rightsToGive,
  withoutAccess,
  withoutEntry,
  withRight,
  type AccessEntry,
} from './access';

const person = (id: string, name: string): PersonRef => ({ id, name, color: 'ocean', label: null });
const mira = person('1', 'Mira');
const oezge = person('2', 'Özge');
const paul = person('3', 'Paul');
const zoe = person('4', 'Zoë');

function entry(of: PersonRef, more: Partial<AccessEntry> = {}): AccessEntry {
  return {
    person: of,
    right: 'view',
    source: 'board_entry',
    entry: 'view',
    canReturn: true,
    staysWithoutEntry: false,
    linkRight: null,
    ...more,
  };
}

const namesOf = (entries: readonly AccessEntry[]) => entries.map((listed) => listed.person.name);

it('SPR-05 AK2: with umlauts should list people by the rules of the language', () => {
  const entries = [zoe, paul, oezge].map((of) => entry(of));

  expect(namesOf(listedEntries(entries, mira.id, 'de'))).toEqual(['Özge', 'Paul', 'Zoë']);
});

it('with the owner among the entries should not list them twice', () => {
  const entries = [entry(mira, { source: 'owner', right: 'full', entry: null }), entry(paul)];

  expect(namesOf(listedEntries(entries, mira.id, 'en'))).toEqual(['Paul']);
});

it('ZUG-12 AK2: with a guest from a link should leave them to the list of the links', () => {
  const guest = { ...person('5', 'Kim'), label: 'guest' } as const;

  expect(listedEntries([entry(guest, { source: 'link' })], undefined, 'en')).toEqual([]);
});

it('ZUG-12 AK3: with a right from a link should offer nothing that the link would raise again', () => {
  expect(rightsToGive({ source: 'link', right: 'comment', linkRight: 'comment' })).toEqual([
    ...['none', 'comment', 'edit', 'full'],
  ]);
  expect(rightsToGive({ source: 'board_entry', right: 'edit', linkRight: null })).toHaveLength(5);
});

it('ZUG-12 AK3: with a link that allows the same as the entry should not offer less either', () => {
  expect(rightsToGive({ source: 'board_entry', right: 'edit', linkRight: 'edit' })).toEqual([
    ...['none', 'edit', 'full'],
  ]);
});

it.each<[string, Right, Right, AccessEntry['source']]>([
  ['less than the link allows', 'view', 'comment', 'link'],
  ['more than the link allows', 'edit', 'edit', 'board_entry'],
  ['no access at all', 'none', 'none', 'board_entry'],
])(
  'ZUG-12 AK3: with %s chosen should show at once what applies',
  (...[, chosen, right, source]) => {
    const before = [entry(paul, { right: 'edit', entry: 'edit', linkRight: 'comment' })];

    expect(withRight(before, paul, chosen)).toMatchObject([{ entry: chosen, right, source }]);
  },
);

it.each<[string, Right, Right | null, Right | null]>([
  ['less chosen than the link allows', 'edit', 'view', 'edit'],
  ['the entry removed', 'edit', null, 'edit'],
  ['as much chosen as the link allows', 'edit', 'edit', null],
  ['a ban', 'none', 'none', null],
])('ZUG-12 AK3: with %s should tell what the link still allows', (...[, right, wanted, left]) => {
  expect(leftByLink({ right, linkRight: 'edit' }, wanted)).toBe(left);
});

it('ZUG-12 AK3: with nothing left of the access should name no link', () => {
  expect(leftByLink(undefined, null)).toBeNull();
});

it.each(['owner', 'administration', 'team_role'] as const)(
  'ZUG-10 AK1: with access as "%s" should offer no change',
  (source) => {
    expect(isFixed({ source })).toBe(true);
  },
);

it.each(['board_entry', 'project_entry', 'team_default', 'link', 'none'] as const)(
  'ZUG-10 AK1: with access from "%s" should offer a change',
  (source) => {
    expect(isFixed({ source })).toBe(false);
  },
);

it('ZUG-09 AK2: with people to invite should offer only those without access', () => {
  expect(withoutAccess([zoe, mira, paul, oezge], [mira.id, paul.id], 'en')).toEqual([oezge, zoe]);
});

it('ZUG-13 AK2: with access given another way should no longer offer to answer the request', () => {
  const requests = [mira, paul, zoe].map((of) => ({
    id: `request-${of.id}`,
    person: of,
    at: '2026-12-30T12:00:00Z',
  }));

  const open = openRequests(requests, [entry(paul), entry(zoe, { right: 'none', entry: 'none' })]);

  expect(open.map(({ person: { name } }) => name)).toEqual(['Mira', 'Zoë']);
});

it('ZUG-12 AK3: with another right for the same person should replace the entry', () => {
  expect(withRight([entry(paul)], paul, 'none')).toEqual([
    entry(paul, { right: 'none', entry: 'none' }),
  ]);
});

it.each([
  ['removed although they could return', { canReturn: true }, null, false],
  ['removed and unable to return', {}, null, true],
  ['removed who keeps access through the team', { staysWithoutEntry: true }, null, false],
  ['banned who had access through the team', { staysWithoutEntry: true }, 'none', true],
  ['banned and unable to return', {}, 'none', true],
  ['given less and unable to return', {}, 'view', false],
] as const)(
  'ZUG-12 AK3, VWC-02 AK1: with somebody %s should know whether that is final',
  (_case, more, now, expected) => {
    const listed = entry(paul, { right: 'edit', canReturn: false, ...more });

    expect(isFinal(listed, now)).toBe(expected);
  },
);

it('ZUG-12 AK3: with a person removed should keep the others', () => {
  expect(withoutEntry([entry(paul), entry(zoe)], paul.id)).toEqual([entry(zoe)]);
});

const nameOf = ({ name }: PersonRef): string => name ?? '';

it('ZUG-09 AK2: with the beginning of a name should find it without its accents, and all without a question', () => {
  const persons = [oezge, paul, zoe];

  expect(personsMatching(persons, ' zoe ', nameOf)).toEqual([zoe]);
  expect(personsMatching(persons, '', nameOf)).toEqual(persons);
  expect(personsMatching(persons, 'zoe@example.org', nameOf)).toEqual([]);
});

it('ZUG-09 AK2: with several people to compare should prepare what was typed only once', () => {
  const normalize = vi.spyOn(String.prototype, 'normalize');

  const matching = personsMatching([oezge, paul, zoe], ' zo ', nameOf);
  const prepared = normalize.mock.contexts.filter((text) => text === 'zo');
  normalize.mockRestore();

  expect(matching).toEqual([zoe]);
  expect(prepared).toHaveLength(1);
});

it('ZUG-09 AK2: with a whole name typed should mean its only bearer', () => {
  expect(personMeant([paul, zoe], undefined, 'Paul ', nameOf)).toBe(paul);
  expect(personMeant([paul, zoe], undefined, 'Pau', nameOf)).toBeUndefined();
});

it('ZUG-09 AK2: with two people of the same name should mean the one picked, never either', () => {
  const other = person('6', 'Paul');

  expect(personMeant([paul, other], undefined, 'Paul', nameOf)).toBeUndefined();
  expect(personMeant([paul, other], other, 'Paul', nameOf)).toBe(other);
});

it('ZUG-09 AK2: with the text changed after picking should mean nobody any more', () => {
  expect(personMeant([paul, zoe], paul, 'Paula', nameOf)).toBeUndefined();
});

it('ZUG-05 AK1: with a name that looks like an address should mean its bearer only once picked', () => {
  const named = person('7', 'chair@example.org');

  expect(personMeant([named], undefined, 'chair@example.org', nameOf)).toBeUndefined();
  expect(personMeant([named], named, 'chair@example.org', nameOf)).toBe(named);
});
