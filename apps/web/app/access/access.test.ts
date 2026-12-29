import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import {
  isFinal,
  isFixed,
  listedEntries,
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
  expect(rightsToGive({ source: 'link', right: 'comment' })).toEqual([
    ...['none', 'comment', 'edit', 'full'],
  ]);
  expect(rightsToGive({ source: 'board_entry', right: 'edit' })).toHaveLength(5);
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
