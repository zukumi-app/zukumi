import type { Place, PlaceChoice } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { isOwnPlace } from './place';
import { choiceOf, moveRange, placeKey } from './place-choices';

const mira = { id: 'mira', name: 'Mira', color: 'ocean', label: null } as const;
const team = { id: 'team', name: 'Product', color: 'berry', sign: 'leaf' } as const;

it('ZUG-09 AK1: with the own personal board should call it own', () => {
  expect(isOwnPlace({ type: 'personal', owner: mira }, 'mira')).toBe(true);
});

it("ZUG-09 AK1: with a board of a team should call it nobody's own", () => {
  expect(isOwnPlace({ type: 'team', team, project: null }, 'mira')).toBe(false);
});

it.each<[Place, PlaceChoice]>([
  [{ type: 'personal', owner: mira }, { type: 'personal' }],
  [
    { type: 'team', team, project: null },
    { type: 'team', team: 'team', project: null },
  ],
  [
    { type: 'team', team, project: { id: 'project', name: 'Launch' } },
    { type: 'team', team: 'team', project: 'project' },
  ],
])('ZUG-08 AK1: with a board at %j should name the place to return to', (place, choice) => {
  expect(choiceOf(place)).toEqual(choice);
});

const personalPlace: Place = { type: 'personal', owner: mira };
const teamPlace: Place = { type: 'team', team, project: null };

it.each([
  ['mira', 'everywhere'],
  ['emil', null],
] as const)(
  'ZUG-09: with a personal board of Mira should offer %s to move it: %s',
  (person, range) => {
    const board = { place: personalPlace, right: 'full' } as const;

    expect(moveRange(board, { person, managesTeam: false })).toBe(range);
  },
);

it.each([
  ['full', true, 'everywhere'],
  ['full', false, 'projects'],
  ['edit', true, null],
] as const)(
  'ZUG-08 AK1: with the right %s to a board of a team and deciding about it %s should offer %s',
  (right, managesTeam, range) => {
    expect(moveRange({ place: teamPlace, right }, { person: 'emil', managesTeam })).toBe(range);
  },
);

it('BRD-04 AK2: with the same team but another project should count as another place', () => {
  const plain = placeKey({ type: 'team', team: 'team', project: null });
  const inProject = placeKey({ type: 'team', team: 'team', project: 'project' });

  expect(plain).not.toBe(inProject);
});

it('ZUG-09 AK2: with the personal place should count as another one than a team', () => {
  const personal = placeKey({ type: 'personal' });
  const inTeam = placeKey({ type: 'team', team: 'team', project: null });

  expect(personal).not.toBe(inTeam);
});
